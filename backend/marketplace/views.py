from django.db import transaction
from django.db.models import Count, Q
from django.http import FileResponse, Http404
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.security import log_security_event
from adminpanel.base import AdminAccessLogMixin
from adminpanel.permissions import IsPlatformAdmin
from dashboard.models import Notification
from properties.models import ListingReport, Property

from .models import CallbackRequest, ProfessionalDocument, ProfessionalProfile, SavedSearch
from .serializers import (
    AdminCallbackSerializer, AdminProfessionalSerializer, CallbackRequestSerializer,
    ProfessionalDocumentSerializer, ProfessionalProfileSerializer, ProfessionalReviewSerializer,
    PublicProfessionalSerializer, SavedSearchSerializer,
)
from .throttling import scoped_throttles

MAX_PROFESSIONAL_DOCUMENTS = 10
# Editing these on a verified profile sends it back for review.
REVIEWED_FIELDS = ("kind", "display_name", "company_name", "rera_number")


class SmallPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 50


def _notify(user, title, message, kind="system"):
    Notification.objects.create(user=user, title=title, message=message, notification_type=kind)


# ---------------------------------------------------------------- professional
class MyProfessionalProfileView(APIView):
    """GET / POST / PATCH the caller's own agent or builder profile."""

    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        if self.request.method in ("POST", "PATCH"):
            return scoped_throttles(self, "professional", super().get_throttles())
        return super().get_throttles()

    def _profile(self, request):
        return ProfessionalProfile.objects.filter(user=request.user).prefetch_related("documents").first()

    def get(self, request):
        profile = self._profile(request)
        return Response({"profile": ProfessionalProfileSerializer(profile).data if profile else None})

    def post(self, request):
        if self._profile(request):
            raise ValidationError({"detail": "You already have a professional profile."})
        if getattr(request.user, "is_privileged", False):
            raise ValidationError({"detail": "Staff accounts cannot apply as agents or builders."})
        ser = ProfessionalProfileSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        profile = ser.save(user=request.user, status="pending", submitted_at=timezone.now())
        log_security_event("professional_profile_submitted", request=request, user=request.user,
                           profile_id=profile.id, kind=profile.kind)
        return Response(ProfessionalProfileSerializer(profile).data, status=status.HTTP_201_CREATED)

    def patch(self, request):
        profile = self._profile(request)
        if not profile:
            raise Http404
        ser = ProfessionalProfileSerializer(profile, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        changed_reviewed = any(
            f in ser.validated_data and ser.validated_data[f] != getattr(profile, f)
            for f in REVIEWED_FIELDS
        )
        extra = {}
        if changed_reviewed or profile.status in ("changes_requested",):
            extra = {"status": "pending", "submitted_at": timezone.now()}
        if profile.status == "rejected" and not changed_reviewed:
            extra = {}
        profile = ser.save(**extra)
        return Response(ProfessionalProfileSerializer(profile).data)


class MyProfessionalDocumentsView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        profile = get_object_or_404(ProfessionalProfile, user=request.user)
        if profile.status == "rejected":
            raise ValidationError({"detail": "This application was not approved. Contact support."})
        if profile.documents.count() >= MAX_PROFESSIONAL_DOCUMENTS:
            raise ValidationError({"detail": f"You can upload up to {MAX_PROFESSIONAL_DOCUMENTS} documents."})
        ser = ProfessionalDocumentSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        upload = ser.validated_data["file"]
        doc = ser.save(profile=profile, original_name=(getattr(upload, "name", "") or "")[:200])
        if profile.status == "changes_requested":
            profile.status = "pending"
            profile.submitted_at = timezone.now()
            profile.save(update_fields=["status", "submitted_at", "updated_at"])
        return Response(ProfessionalDocumentSerializer(doc).data, status=status.HTTP_201_CREATED)


class MyProfessionalDocumentDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, doc_id):
        doc = get_object_or_404(ProfessionalDocument, pk=doc_id, profile__user=request.user)
        if doc.profile.status == "verified":
            raise ValidationError({"detail": "Documents of a verified profile can't be removed."})
        doc.file.delete(save=False)
        doc.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProfessionalDocumentDownloadView(APIView):
    """Private stream: the applicant or a platform admin only."""

    permission_classes = [IsAuthenticated]

    def get(self, request, doc_id):
        doc = get_object_or_404(ProfessionalDocument.objects.select_related("profile"), pk=doc_id)
        user = request.user
        is_admin = IsPlatformAdmin().has_permission(request, self)
        if doc.profile.user_id != user.id and not is_admin:
            raise Http404
        try:
            handle = doc.file.open("rb")
        except (FileNotFoundError, OSError):
            raise Http404
        ext = doc.file.name.rsplit(".", 1)[-1]
        resp = FileResponse(handle, as_attachment=True,
                            filename=f"{doc.doc_type}-{doc.id}.{ext}")
        resp["Cache-Control"] = "private, no-store"
        resp["X-Content-Type-Options"] = "nosniff"
        return resp


class PublicProfessionalView(APIView):
    """A verified agent / builder's public profile and listing count."""

    permission_classes = [AllowAny]

    def get(self, request, pk):
        profile = get_object_or_404(
            ProfessionalProfile.objects.filter(status="verified").annotate(
                listing_count=Count("user__properties", distinct=True)),
            pk=pk,
        )
        data = PublicProfessionalSerializer(profile).data
        data["owner_id"] = profile.user_id
        return Response(data)


# ---------------------------------------------------------------- saved search
class SavedSearchViewSet(viewsets.ModelViewSet):
    serializer_class = SavedSearchSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete"]

    def get_queryset(self):
        return SavedSearch.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        if self.get_queryset().count() >= SavedSearch.MAX_PER_USER:
            raise ValidationError({"detail": f"You can keep up to {SavedSearch.MAX_PER_USER} saved searches."})
        serializer.save(user=self.request.user, last_checked_at=timezone.now())

    @action(detail=True, methods=["post"], url_path="seen")
    def seen(self, request, pk=None):
        """The member opened the results: reset the 'new since' marker."""
        search = self.get_object()
        search.last_checked_at = timezone.now()
        search.last_alert_count = 0
        search.save(update_fields=["last_checked_at", "last_alert_count"])
        return Response(self.get_serializer(search).data)


# ---------------------------------------------------------------- callbacks
class CallbackRequestViewSet(mixins.CreateModelMixin, mixins.ListModelMixin,
                             viewsets.GenericViewSet):
    serializer_class = CallbackRequestSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = SmallPagination
    MAX_ACTIVE = 3

    def get_throttles(self):
        if self.action == "create":
            return scoped_throttles(self, "callback", super().get_throttles())
        return super().get_throttles()

    def get_queryset(self):
        return CallbackRequest.objects.filter(user=self.request.user).select_related("property")

    def perform_create(self, serializer):
        if self.get_queryset().filter(status__in=CallbackRequest.ACTIVE).count() >= self.MAX_ACTIVE:
            raise ValidationError({"detail": "You already have callback requests waiting. "
                                             "We'll call you about those first."})
        prop = serializer.validated_data.get("property")
        if prop is not None and not Property.objects.filter(pk=prop.pk).exists():
            raise ValidationError({"property": "Unknown property."})
        serializer.save(user=self.request.user)

    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel(self, request, pk=None):
        cb = get_object_or_404(self.get_queryset(), pk=pk)
        if cb.status not in CallbackRequest.ACTIVE:
            raise ValidationError({"detail": "This request is already closed."})
        cb.status = "cancelled"
        cb.save(update_fields=["status", "updated_at"])
        return Response(self.get_serializer(cb).data)


# ---------------------------------------------------------------- admin
class AdminMixin(AdminAccessLogMixin):
    permission_classes = [IsPlatformAdmin]
    throttle_scope = "admin"


class AdminProfessionalListView(AdminMixin, APIView):
    def get(self, request):
        qs = ProfessionalProfile.objects.select_related("user").prefetch_related("documents")
        st = request.query_params.get("status")
        if st in dict(ProfessionalProfile.STATUS_CHOICES):
            qs = qs.filter(status=st)
        q = (request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(display_name__icontains=q) | Q(company_name__icontains=q)
                           | Q(user__email__icontains=q) | Q(rera_number__icontains=q))
        qs = qs.order_by("status" if st else "-submitted_at", "-submitted_at")
        paginator = SmallPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(AdminProfessionalSerializer(page, many=True).data)


class AdminProfessionalReviewView(AdminMixin, APIView):
    def get(self, request, pk):
        profile = get_object_or_404(ProfessionalProfile.objects.select_related("user"), pk=pk)
        return Response(AdminProfessionalSerializer(profile).data)

    def post(self, request, pk):
        ser = ProfessionalReviewSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        action_ = ser.validated_data["action"]
        note = (ser.validated_data.get("note") or "").strip()
        with transaction.atomic():
            profile = get_object_or_404(ProfessionalProfile.objects.select_for_update(), pk=pk)
            if action_ == "verify" and not profile.documents.exists():
                raise ValidationError({"detail": "No documents uploaded - request them first."})
            profile.status = {"verify": "verified", "request_changes": "changes_requested",
                              "reject": "rejected"}[action_]
            profile.review_note = note
            profile.reviewed_by = request.user
            profile.reviewed_at = timezone.now()
            profile.save(update_fields=["status", "review_note", "reviewed_by", "reviewed_at", "updated_at"])
        titles = {
            "verify": ("Professional profile verified",
                       f"Your {profile.get_kind_display().lower()} profile is verified. "
                       "Your listings now show the verified professional badge."),
            "request_changes": ("Changes needed on your professional profile", note),
            "reject": ("Professional profile not approved", note),
        }
        _notify(profile.user, *titles[action_])
        log_security_event("professional_profile_reviewed", request=request, user=request.user,
                           profile_id=profile.id, action=action_)
        return Response(AdminProfessionalSerializer(profile).data)


class AdminListingReportListView(AdminMixin, APIView):
    def get(self, request):
        qs = ListingReport.objects.select_related("reporter", "property", "property__owner")
        st = request.query_params.get("status")
        if st in dict(ListingReport.STATUS_CHOICES):
            qs = qs.filter(status=st)
        paginator = SmallPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response([_report_row(r) for r in page])


def _report_row(r):
    return {
        "id": r.id, "property_id": r.property_id, "property_title": r.property_title,
        "property_owner_email": getattr(getattr(r.property, "owner", None), "email", ""),
        "reporter_email": r.reporter.email, "reason": r.reason,
        "reason_display": r.get_reason_display(), "details": r.details,
        "status": r.status, "status_display": r.get_status_display(),
        "resolution_note": r.resolution_note, "handled_at": r.handled_at,
        "created_at": r.created_at,
        "listing_on_hold": bool(r.property and r.property.moderation_hold),
        "listing_hold_note": (r.property.moderation_note if r.property else ""),
        "open_reports_on_listing": (
            ListingReport.objects.filter(property_id=r.property_id,
                                         status__in=["open", "reviewing"]).count()
            if r.property_id else 0),
    }


class AdminListingReportDetailView(AdminMixin, APIView):
    def patch(self, request, pk):
        report = get_object_or_404(ListingReport.objects.select_related("reporter", "property"), pk=pk)
        new_status = request.data.get("status")
        if new_status not in dict(ListingReport.STATUS_CHOICES):
            raise ValidationError({"status": "Unknown status."})
        note = str(request.data.get("resolution_note") or "").strip()[:1000]
        if new_status in ("resolved", "dismissed") and not note:
            raise ValidationError({"resolution_note": "Record what was decided."})
        report.status = new_status
        report.resolution_note = note
        report.handled_by = request.user
        report.handled_at = timezone.now()
        report.save(update_fields=["status", "resolution_note", "handled_by", "handled_at"])
        if new_status in ("resolved", "dismissed"):
            _notify(report.reporter, "Update on your listing report",
                    f'We reviewed your report about "{report.property_title}": '
                    f"{report.get_status_display()}.", "property")
        log_security_event("listing_report_handled", request=request, user=request.user,
                           report_id=report.id, status=new_status)
        return Response(_report_row(report))

    def post(self, request, pk):
        """Act on the reported listing without leaving the report.

        action: "hold"      hide it from everyone but the owner (message required)
                "ask_owner" notify the owner to correct it (message required)
                "release"   lift a hold
        The owner is never told who reported the listing."""
        report = get_object_or_404(ListingReport.objects.select_related("reporter", "property__owner"), pk=pk)
        prop = report.property
        if prop is None:
            raise ValidationError({"detail": "This listing no longer exists."})
        action = request.data.get("action")
        message = str(request.data.get("message") or "").strip()[:500]
        if action not in ("hold", "ask_owner", "release"):
            raise ValidationError({"action": "Choose hold, ask_owner or release."})
        if action in ("hold", "ask_owner") and not message:
            raise ValidationError({"message": "Tell the owner what needs to change."})
        if action == "hold":
            prop.moderation_hold, prop.moderation_note = True, message
            prop.save(update_fields=["moderation_hold", "moderation_note", "updated_at"])
            _notify(prop.owner, "Your listing is on hold",
                    f'"{prop.title}" is hidden from search while HOMLYO reviews it. {message}', "property")
        elif action == "ask_owner":
            _notify(prop.owner, "Please review your listing",
                    f'HOMLYO asks you to check "{prop.title}": {message}', "property")
        else:
            prop.moderation_hold, prop.moderation_note = False, ""
            prop.save(update_fields=["moderation_hold", "moderation_note", "updated_at"])
            _notify(prop.owner, "Your listing is visible again",
                    f'"{prop.title}" is back in search results.', "property")
        if report.status == "open":
            report.status, report.handled_by, report.handled_at = "reviewing", request.user, timezone.now()
            report.save(update_fields=["status", "handled_by", "handled_at"])
        log_security_event("listing_moderation", request=request, user=request.user,
                           report_id=report.id, property_id=prop.id, action=action)
        report.refresh_from_db()
        return Response(_report_row(report))


class AdminCallbackListView(AdminMixin, APIView):
    def get(self, request):
        qs = CallbackRequest.objects.select_related("user", "property")
        st = request.query_params.get("status")
        if st in dict(CallbackRequest.STATUS_CHOICES):
            qs = qs.filter(status=st)
        qs = qs.order_by("preferred_date", "created_at") if st in CallbackRequest.ACTIVE else qs
        paginator = SmallPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(AdminCallbackSerializer(page, many=True).data)


class AdminCallbackDetailView(AdminMixin, APIView):
    def patch(self, request, pk):
        cb = get_object_or_404(CallbackRequest.objects.select_related("user"), pk=pk)
        new_status = request.data.get("status", cb.status)
        if new_status not in dict(CallbackRequest.STATUS_CHOICES):
            raise ValidationError({"status": "Unknown status."})
        cb.status = new_status
        if "staff_note" in request.data:
            cb.staff_note = str(request.data.get("staff_note") or "").strip()[:500]
        cb.handled_by = request.user
        cb.save(update_fields=["status", "staff_note", "handled_by", "updated_at"])
        if new_status == "scheduled":
            _notify(cb.user, "Callback scheduled",
                    f"The HOMLYO team will call you on {cb.preferred_date:%d %b %Y} "
                    f"({cb.get_preferred_slot_display()}).")
        return Response(AdminCallbackSerializer(cb).data)
