"""Admin Dashboard API - mounted at /api/admin/.

Every view derives from ``AdminAPIView``: JWT authentication (the existing
SimpleJWT setup), ``IsPlatformAdmin`` permission, ``admin`` throttle scope,
and audit logging of every denied attempt. Every state change is audited
with ``log_security_event``.

Property verification decisions and refunds are intentionally NOT
re-implemented here: the Admin UI calls the existing, audited endpoints
(/api/properties/properties/{id}/verify/, .../documents/{id}/review,
/api/payments/refunds/) so their state machines, e-mails and gateway logic
stay single-sourced.
"""

import csv
import datetime as dt
from collections import defaultdict

from django.db.models import Count, Prefetch, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from accounts.models import User
from accounts.security import log_security_event, mask_email
from dashboard.models import Enquiry
from memberships.models import UserMembership
from payments.models import PaymentRefund, PaymentTransaction
from properties.models import Property
from security.models import SecurityAssessment, SecurityOrder

from . import serializers as s
from .base import AdminAPIView
from .services import AdminActionError, update_user_access


def _int(value, default=None):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _date_param(value, name):
    if not value:
        return None
    try:
        return dt.date.fromisoformat(value)
    except ValueError:
        raise ValidationError({name: "Use the YYYY-MM-DD format."})


def _apply_date_range(qs, params, field="created_at"):
    date_from = _date_param(params.get("from"), "from")
    date_to = _date_param(params.get("to"), "to")
    if date_from:
        qs = qs.filter(**{f"{field}__date__gte": date_from})
    if date_to:
        qs = qs.filter(**{f"{field}__date__lte": date_to})
    return qs


def _money_by_currency(qs, field="amount"):
    return {
        row["currency"]: str(row["total"] or 0)
        for row in qs.values("currency").annotate(total=Sum(field)).order_by("currency")
    }


# ============================================================
# WHO AM I (server-side confirmation for the React guard)
# ============================================================

class AdminMeView(AdminAPIView):
    """GET /api/admin/me/ - 200 only for a platform admin."""

    def get(self, request):
        user = request.user
        return Response({
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "is_superuser": user.is_superuser,
            "permissions": {
                "manage_users": True,
                "manage_admins": bool(user.is_superuser),
            },
        })


# ============================================================
# OVERVIEW
# ============================================================

class AdminOverviewView(AdminAPIView):
    """GET /api/admin/overview/ - headline numbers + recent activity."""

    def get(self, request):
        now = timezone.now()
        d7 = now - dt.timedelta(days=7)
        d30 = now - dt.timedelta(days=30)

        users = User.objects.all()
        properties = Property.objects.all()
        txns = PaymentTransaction.objects.all()

        role_counts = dict(users.values_list("role").annotate(c=Count("id")).order_by())
        verification_counts = dict(
            properties.values_list("verification_status").annotate(c=Count("id")).order_by()
        )

        captured_30 = txns.filter(status="captured", captured_at__gte=d30)

        data = {
            "users": {
                "total": users.count(),
                "active": users.filter(is_active=True).count(),
                "unverified": users.filter(is_verified=False).count(),
                "new_7d": users.filter(date_joined__gte=d7).count(),
                "new_30d": users.filter(date_joined__gte=d30).count(),
                "by_role": role_counts,
            },
            "properties": {
                "total": properties.count(),
                "new_30d": properties.filter(created_at__gte=d30).count(),
                "verified": properties.filter(is_verified=True).count(),
                "by_verification": verification_counts,
                "awaiting_review": properties.filter(
                    verification_status__in=["pending", "in_review"]
                ).count(),
            },
            "payments": {
                "captured_30d_count": captured_30.count(),
                "captured_30d_amount": _money_by_currency(captured_30),
                "failed_30d": txns.filter(status="failed", created_at__gte=d30).count(),
                "refunds_open": PaymentRefund.objects.filter(
                    status__in=["requested", "pending"]
                ).count(),
            },
            "protection": {
                "active_orders": SecurityOrder.objects.filter(status="active").count(),
                "open_assessments": SecurityAssessment.objects.filter(
                    status__in=SecurityAssessment.OPEN_STATUSES
                ).count(),
            },
            "memberships": {
                "active": UserMembership.objects.filter(status="active").count(),
            },
            "enquiries": {
                "new": Enquiry.objects.filter(status="new").count(),
                "total": Enquiry.objects.count(),
            },
            "recent": {
                "users": [
                    {"id": u.id, "name": u.name, "email": u.email, "role": u.role,
                     "date_joined": u.date_joined}
                    for u in users.order_by("-date_joined")[:5]
                ],
                "properties": [
                    {"id": p.id, "title": p.title, "city": p.city,
                     "verification_status": p.verification_status, "created_at": p.created_at}
                    for p in properties.order_by("-created_at")[:5]
                ],
                "payments": s.AdminTransactionSerializer(
                    txns.select_related("user", "order", "membership_checkout")
                    .prefetch_related("refunds").order_by("-created_at")[:5],
                    many=True,
                ).data,
                "enquiries": [
                    {"id": e.id, "full_name": e.full_name,
                     "interest": e.get_interest_display(), "status": e.status,
                     "created_at": e.created_at}
                    for e in Enquiry.objects.order_by("-created_at")[:5]
                ],
            },
            "generated_at": now,
        }
        return Response(data)


# ============================================================
# USERS
# ============================================================

class AdminUserListView(AdminAPIView):
    """GET /api/admin/users/?q=&role=&is_active=&is_verified=&ordering="""

    ORDERING = {
        "newest": "-date_joined", "oldest": "date_joined",
        "name": "name", "email": "email", "last_login": "-last_login",
    }

    def get(self, request):
        p = request.query_params
        qs = User.objects.annotate(property_count=Count("properties"))
        q = (p.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(email__icontains=q) | Q(name__icontains=q) | Q(mobile__icontains=q))
        if p.get("role") in dict(User.ROLE_CHOICES):
            qs = qs.filter(role=p["role"])
        for flag in ("is_active", "is_verified", "phone_verified", "email_verified"):
            if p.get(flag) in ("true", "false"):
                qs = qs.filter(**{flag: p[flag] == "true"})
        qs = qs.order_by(self.ORDERING.get(p.get("ordering"), "-date_joined"), "-id")
        return self.paginate(qs, s.AdminUserListSerializer)


class AdminUserDetailView(AdminAPIView):
    """GET / PATCH /api/admin/users/{id}/  (PATCH: role, is_active)."""

    def _get(self, pk):
        return get_object_or_404(
            User.objects.annotate(property_count=Count("properties")), pk=pk
        )

    def get(self, request, pk):
        user = self._get(pk)
        log_security_event("admin_user_view", request=request, user=request.user,
                           target_user_id=user.pk)
        return Response(s.AdminUserDetailSerializer(user).data)

    def patch(self, request, pk):
        ser = s.AdminUserUpdateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            update_user_access(
                request.user, pk,
                role=ser.validated_data.get("role"),
                is_active=ser.validated_data.get("is_active"),
                request=request,
            )
        except AdminActionError as exc:
            return Response({"detail": exc.message, "code": exc.code}, status=exc.status)
        return Response(s.AdminUserDetailSerializer(self._get(pk)).data)


# ============================================================
# PROPERTIES
# ============================================================

class AdminPropertyListView(AdminAPIView):
    """GET /api/admin/properties/?q=&verification_status=&status=&purpose=
    &property_type=&city=&owner=&ordering="""

    ORDERING = {
        "newest": "-created_at", "oldest": "created_at",
        "price_asc": "price", "price_desc": "-price", "updated": "-updated_at",
    }

    def get(self, request):
        p = request.query_params
        qs = Property.objects.select_related("owner").annotate(document_count=Count("documents"))
        q = (p.get("q") or "").strip()
        if q:
            qs = qs.filter(
                Q(title__icontains=q) | Q(city__icontains=q) | Q(location__icontains=q)
                | Q(owner__email__icontains=q) | Q(owner__name__icontains=q)
            )
        choices = {
            "verification_status": Property.VERIFICATION_CHOICES,
            "status": Property.STATUS_CHOICES,
            "purpose": Property.PURPOSE_CHOICES,
            "property_type": Property.PROPERTY_TYPES,
        }
        for field, options in choices.items():
            if p.get(field) in dict(options):
                qs = qs.filter(**{field: p[field]})
        if p.get("city"):
            qs = qs.filter(city__iexact=p["city"].strip())
        if _int(p.get("owner")):
            qs = qs.filter(owner_id=_int(p["owner"]))
        qs = _apply_date_range(qs, p)
        qs = qs.order_by(self.ORDERING.get(p.get("ordering"), "-created_at"), "-id")
        return self.paginate(qs, s.AdminPropertyListSerializer)


class AdminPropertyDetailView(AdminAPIView):
    """GET / PATCH (listing status) / DELETE /api/admin/properties/{id}/"""

    def _get(self, pk):
        return get_object_or_404(
            Property.objects.select_related("owner").prefetch_related("documents")
            .annotate(document_count=Count("documents")),
            pk=pk,
        )

    def get(self, request, pk):
        obj = self._get(pk)
        # The owner's full mobile is shown here, so the view itself is audited.
        log_security_event("admin_property_view", request=request, user=request.user,
                           property_id=obj.pk, owner_id=obj.owner_id)
        return Response(s.AdminPropertyDetailSerializer(obj).data)

    def patch(self, request, pk):
        obj = self._get(pk)
        ser = s.AdminPropertyUpdateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        old = obj.status
        obj.status = ser.validated_data["status"]
        obj.save(update_fields=["status", "updated_at"])
        log_security_event("admin_property_update", request=request, user=request.user,
                           property_id=obj.pk, status_from=old, status_to=obj.status)
        return Response(s.AdminPropertyDetailSerializer(self._get(pk)).data)

    def delete(self, request, pk):
        obj = self._get(pk)
        owner_id = obj.owner_id
        obj.delete()  # media cleanup runs in properties.signals
        log_security_event("admin_property_delete", request=request, user=request.user,
                           property_id=pk, owner_id=owner_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


# ============================================================
# VERIFICATIONS
# ============================================================

class AdminVerificationQueueView(AdminAPIView):
    """GET /api/admin/verifications/properties/?verification_status=

    Defaults to everything awaiting a decision. Decisions are made through
    the existing /api/properties/properties/{id}/verify/ endpoint."""

    def get(self, request):
        p = request.query_params
        qs = Property.objects.select_related("owner").annotate(document_count=Count("documents"))
        wanted = p.get("verification_status")
        if wanted in dict(Property.VERIFICATION_CHOICES):
            qs = qs.filter(verification_status=wanted)
        else:
            qs = qs.filter(verification_status__in=["pending", "in_review"])
        q = (p.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(title__icontains=q) | Q(owner__email__icontains=q) | Q(city__icontains=q))
        return self.paginate(qs.order_by("created_at", "id"), s.AdminPropertyListSerializer)


class AdminOwnerVerificationView(AdminAPIView):
    """GET /api/admin/verifications/owners/?q=&state=pending|verified

    Read-only. Owner verification = account OTP proofs (e-mail + phone) and
    the identity / ownership documents attached to their properties. Admins
    cannot mark an OTP proof as done - that would bypass OTP verification.
    """

    def get(self, request):
        p = request.query_params
        verified_doc = Q(properties__documents__status="verified")
        qs = (
            User.objects.filter(properties__isnull=False)
            .annotate(
                property_count=Count("properties", distinct=True),
                verified_property_count=Count(
                    "properties", filter=Q(properties__is_verified=True), distinct=True
                ),
                identity_docs=Count(
                    "properties__documents",
                    filter=Q(properties__documents__doc_type="identity"), distinct=True,
                ),
                identity_docs_verified=Count(
                    "properties__documents",
                    filter=Q(properties__documents__doc_type="identity") & verified_doc,
                    distinct=True,
                ),
                ownership_docs=Count(
                    "properties__documents",
                    filter=Q(properties__documents__doc_type="ownership"), distinct=True,
                ),
                ownership_docs_verified=Count(
                    "properties__documents",
                    filter=Q(properties__documents__doc_type="ownership") & verified_doc,
                    distinct=True,
                ),
            )
            .distinct()
        )
        q = (p.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(email__icontains=q) | Q(name__icontains=q))
        state = p.get("state")
        if state == "pending":
            qs = qs.filter(Q(email_verified=False) | Q(phone_verified=False) | Q(identity_docs_verified=0))
        elif state == "verified":
            qs = qs.filter(email_verified=True, phone_verified=True, identity_docs_verified__gt=0)
        return self.paginate(qs.order_by("-date_joined", "-id"), s.OwnerVerificationSerializer)


# ============================================================
# PAYMENTS
# ============================================================

def _transactions():
    return PaymentTransaction.objects.select_related(
        "user", "order", "membership_checkout"
    ).prefetch_related(Prefetch("refunds", queryset=PaymentRefund.objects.order_by("-created_at")))


class AdminTransactionListView(AdminAPIView):
    """GET /api/admin/payments/transactions/?q=&status=&kind=&mode=&from=&to="""

    def get(self, request):
        p = request.query_params
        qs = _transactions()
        if p.get("status") in dict(PaymentTransaction.STATUS_CHOICES):
            qs = qs.filter(status=p["status"])
        if p.get("kind") == "membership":
            qs = qs.filter(membership_checkout__isnull=False)
        elif p.get("kind") == "security_order":
            qs = qs.filter(order__isnull=False)
        if p.get("mode") in ("test", "live"):
            qs = qs.filter(mode=p["mode"])
        q = (p.get("q") or "").strip()
        if q:
            qs = qs.filter(
                Q(order__order_id__icontains=q)
                | Q(membership_checkout__checkout_id__icontains=q)
                | Q(user__email__icontains=q)
                | Q(provider_payment_id__icontains=q)
                | Q(provider_order_id__icontains=q)
            )
        qs = _apply_date_range(qs, p).order_by("-created_at", "-id")

        totals_qs = qs.filter(status="captured")
        response = self.paginate(qs, s.AdminTransactionSerializer)
        response.data["summary"] = {
            "captured_count": totals_qs.count(),
            "captured_amount": _money_by_currency(totals_qs),
        }
        return response


class AdminTransactionDetailView(AdminAPIView):
    """GET /api/admin/payments/transactions/{id}/"""

    def get(self, request, pk):
        txn = get_object_or_404(_transactions(), pk=pk)
        return Response(s.AdminTransactionDetailSerializer(txn).data)


# ============================================================
# ENQUIRIES
# ============================================================

class AdminEnquiryListView(AdminAPIView):
    """GET /api/admin/enquiries/?q=&status=&interest=&from=&to="""

    def get(self, request):
        p = request.query_params
        qs = Enquiry.objects.all()
        if p.get("status") in dict(Enquiry.STATUS_CHOICES):
            qs = qs.filter(status=p["status"])
        if p.get("interest") in dict(Enquiry.INTEREST_CHOICES):
            qs = qs.filter(interest=p["interest"])
        q = (p.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(full_name__icontains=q) | Q(email__icontains=q) | Q(phone__icontains=q))
        qs = _apply_date_range(qs, p).order_by("-created_at", "-id")
        response = self.paginate(qs, s.AdminEnquiryListSerializer)
        response.data["counts"] = dict(
            Enquiry.objects.values_list("status").annotate(c=Count("id")).order_by()
        )
        return response


class AdminEnquiryDetailView(AdminAPIView):
    """GET / PATCH (status) /api/admin/enquiries/{id}/"""

    def get(self, request, pk):
        enquiry = get_object_or_404(Enquiry, pk=pk)
        # Full contact details are shown here, so the view itself is audited.
        log_security_event("admin_enquiry_view", request=request, user=request.user,
                           enquiry_id=enquiry.pk)
        return Response(s.AdminEnquirySerializer(enquiry).data)

    def patch(self, request, pk):
        enquiry = get_object_or_404(Enquiry, pk=pk)
        ser = s.AdminEnquiryUpdateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        old = enquiry.status
        enquiry.status = ser.validated_data["status"]
        enquiry.save(update_fields=["status"])
        log_security_event("admin_enquiry_update", request=request, user=request.user,
                           enquiry_id=enquiry.pk, status_from=old, status_to=enquiry.status)
        return Response(s.AdminEnquirySerializer(enquiry).data)


# ============================================================
# REPORTS
# ============================================================

MAX_REPORT_DAYS = 366


def _report_range(params):
    today = timezone.now().date()
    date_to = _date_param(params.get("to"), "to") or today
    date_from = _date_param(params.get("from"), "from") or (date_to - dt.timedelta(days=29))
    if date_from > date_to:
        raise ValidationError({"from": "'from' must be on or before 'to'."})
    if (date_to - date_from).days + 1 > MAX_REPORT_DAYS:
        raise ValidationError({"from": f"The range can be at most {MAX_REPORT_DAYS} days."})
    return date_from, date_to


def _daily(qs, field, date_from, date_to, value=None):
    qs = qs.filter(**{f"{field}__date__gte": date_from, f"{field}__date__lte": date_to})
    agg = Sum(value) if value else Count("id")
    return {
        row["day"]: row["v"] or 0
        for row in qs.annotate(day=TruncDate(field)).values("day").annotate(v=agg).order_by()
    }


def build_report(date_from, date_to):
    signups = _daily(User.objects.all(), "date_joined", date_from, date_to)
    listings = _daily(Property.objects.all(), "created_at", date_from, date_to)
    enquiries = _daily(Enquiry.objects.all(), "created_at", date_from, date_to)
    captured = PaymentTransaction.objects.filter(status="captured")
    payments = _daily(captured, "captured_at", date_from, date_to)
    revenue = _daily(captured, "captured_at", date_from, date_to, value="amount")

    series = []
    day = date_from
    while day <= date_to:
        series.append({
            "date": day.isoformat(),
            "signups": signups.get(day, 0),
            "listings": listings.get(day, 0),
            "enquiries": enquiries.get(day, 0),
            "payments": payments.get(day, 0),
            "revenue": str(revenue.get(day, 0)),
        })
        day += dt.timedelta(days=1)

    in_range = dict(created_at__date__gte=date_from, created_at__date__lte=date_to)
    props = Property.objects.filter(**in_range)
    captured_range = captured.filter(captured_at__date__gte=date_from, captured_at__date__lte=date_to)

    revenue_by_kind = defaultdict(dict)
    for kind, field in (("security_order", "order__isnull"), ("membership", "membership_checkout__isnull")):
        revenue_by_kind[kind] = _money_by_currency(captured_range.filter(**{field: False}))

    refunds = PaymentRefund.objects.filter(status="processed",
                                           processed_at__date__gte=date_from,
                                           processed_at__date__lte=date_to)
    return {
        "from": date_from.isoformat(),
        "to": date_to.isoformat(),
        "series": series,
        "totals": {
            "signups": sum(signups.values()),
            "listings": sum(listings.values()),
            "enquiries": sum(enquiries.values()),
            "payments": sum(payments.values()),
            "revenue": _money_by_currency(captured_range),
            "refunds": _money_by_currency(refunds),
            "refund_count": refunds.count(),
        },
        "breakdowns": {
            "listings_by_city": list(
                props.values("city").annotate(count=Count("id")).order_by("-count", "city")[:10]
            ),
            "listings_by_type": list(
                props.values("property_type").annotate(count=Count("id")).order_by("-count")
            ),
            "verification_outcomes": {
                "approved": Property.objects.filter(
                    verified_at__date__gte=date_from, verified_at__date__lte=date_to
                ).count(),
                "currently_rejected": props.filter(verification_status="rejected").count(),
                "awaiting": props.filter(verification_status__in=["pending", "in_review"]).count(),
            },
            "revenue_by_kind": dict(revenue_by_kind),
            "enquiries_by_interest": [
                {"interest": dict(Enquiry.INTEREST_CHOICES).get(r["interest"], r["interest"]),
                 "count": r["count"]}
                for r in Enquiry.objects.filter(**in_range)
                .values("interest").annotate(count=Count("id")).order_by("-count")
            ],
        },
    }


class AdminReportView(AdminAPIView):
    """GET /api/admin/reports/?from=YYYY-MM-DD&to=YYYY-MM-DD (default 30 days)"""

    def get(self, request):
        date_from, date_to = _report_range(request.query_params)
        return Response(build_report(date_from, date_to))


class AdminReportExportView(AdminAPIView):
    """GET /api/admin/reports/export/?from=&to= - daily series as CSV.
    Aggregates only: no personal data in the export."""

    def get(self, request):
        date_from, date_to = _report_range(request.query_params)
        report = build_report(date_from, date_to)
        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = (
            f'attachment; filename="homlyo-report-{report["from"]}-to-{report["to"]}.csv"'
        )
        writer = csv.writer(response)
        writer.writerow(["date", "signups", "listings", "enquiries", "payments", "revenue"])
        for row in report["series"]:
            writer.writerow([row["date"], row["signups"], row["listings"], row["enquiries"],
                             row["payments"], row["revenue"]])
        log_security_event("admin_report_export", request=request, user=request.user,
                           date_from=report["from"], date_to=report["to"])
        return response


# ============================================================
# SYSTEM (read-only)
# ============================================================

class AdminSystemView(AdminAPIView):
    """GET /api/admin/system/ - read-only status. Exposes no secrets and
    offers no way to change payment, e-mail or SMS configuration."""

    def get(self, request):
        from django.conf import settings

        payments = getattr(settings, "PAYMENTS", {}) or {}
        sms_provider = (getattr(settings, "SMS", {}) or {}).get("PROVIDER", "")
        return Response({
            "environment": getattr(settings, "DJANGO_ENV", "development"),
            "debug": bool(settings.DEBUG),
            "payments": {
                "provider": payments.get("PROVIDER", ""),
                "mode": payments.get("MODE", "test"),
                "currency": payments.get("CURRENCY", "INR"),
            },
            # "django.core.mail.backends.smtp.EmailBackend" -> "smtp"
            "email_backend": (settings.EMAIL_BACKEND.rsplit(".", 2)[-2:-1] or ["custom"])[0],
            "sms_provider": sms_provider,
            "jwt": {
                "access_minutes": int(settings.SIMPLE_JWT["ACCESS_TOKEN_LIFETIME"].total_seconds() // 60),
                "refresh_days": settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].days,
            },
            "signed_in_as": mask_email(request.user.email),
            "scheduler": scheduler_status(),
        })


def scheduler_status():
    """Per-job heartbeat from run_scheduler; "late" when a job hasn't
    finished within twice its interval (or has never run)."""
    from datetime import timedelta

    from django.utils import timezone

    from dashboard.management.commands.run_scheduler import JOBS
    from dashboard.models import SchedulerRun

    rows = {r.job: r for r in SchedulerRun.objects.all()}
    now = timezone.now()
    jobs = []
    for name, interval in JOBS:
        r = rows.get(name)
        late = r is None or r.last_finished is None or now - r.last_finished > timedelta(seconds=2 * interval)
        jobs.append({
            "job": name,
            "interval_seconds": interval,
            "last_finished": r.last_finished if r else None,
            "last_ok": bool(r and r.last_ok),
            "last_error": r.last_error if r else "",
            "runs": r.runs if r else 0,
            "failures": r.failures if r else 0,
            "late": late,
        })
    return {"healthy": all(j["last_ok"] and not j["late"] for j in jobs), "jobs": jobs}
