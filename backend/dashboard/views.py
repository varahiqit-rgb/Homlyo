import logging

from django.contrib.auth import get_user_model
from django.contrib.auth import update_session_auth_hash

from django.db.models import Q

from rest_framework import (
    generics,
    permissions,
    status,
    serializers,
)

from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import AllowAny
from rest_framework.throttling import ScopedRateThrottle

from accounts.security import log_security_event, revoke_all_refresh_tokens
from emails import events as email_events

from security.models import (
    SecurityPlan,
    SecurityOrder,
)

from security.serializers import (
    SecurityOrderCreateSerializer,
)

logger = logging.getLogger("homlyo")

from .models import (
    PropertySecurity,
    Inspection,
    SavedProperty,
    Notification,
)

from .serializers import (
    SecurityPlanSerializer,
    PropertySecuritySerializer,
    InspectionSerializer,
    SavedPropertySerializer,
    NotificationSerializer,
    SecurityOrderSerializer,
    EnquirySerializer,
)


User = get_user_model()

from properties.models import Property  # noqa: E402


class PropertyContextMixin:
    """Batch-load every Property referenced by the rows being serialized and
    hand it to the serializer via context, so ``get_property`` never issues
    a per-row query (PropertySecurity / SavedProperty store a bare
    ``property_id``, not a FK, so ``select_related`` isn't possible).

    Hooked into ``get_serializer`` so it sees exactly the rows DRF is about
    to serialize (the current page) - it used to re-run the whole,
    unpaginated queryset a second time just to collect the ids.
    """

    def get_serializer(self, *args, **kwargs):
        rows = args[0] if args else kwargs.get("instance")
        if kwargs.get("many") and rows is not None:
            rows = list(rows)
            args = (rows,) + tuple(args[1:]) if args else args
            if not args:
                kwargs["instance"] = rows
            ctx = self.get_serializer_context()
            ids = {r.property_id for r in rows if getattr(r, "property_id", None)}
            if ids:
                ctx["properties_by_id"] = Property.objects.in_bulk(ids)
            kwargs["context"] = ctx
            return self.get_serializer_class()(*args, **kwargs)
        return super().get_serializer(*args, **kwargs)


# ============================================================
# SECURITY PLANS
# GET /api/dashboard/security-plans/
#
# Compatibility endpoint.
# Actual SecurityPlan belongs to security app.
# ============================================================

class SecurityPlanListView(
    generics.ListAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = SecurityPlanSerializer

    def get_queryset(self):

        return SecurityPlan.objects.filter(
            is_active=True
        ).order_by(
            "price"
        )


# ============================================================
# MY SECURITY
# ============================================================

class MySecurityListView(
    PropertyContextMixin,
    generics.ListAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = PropertySecuritySerializer

    def get_queryset(self):

        return (
            PropertySecurity.objects
            .filter(
                user=self.request.user
            )
            .select_related(
                "plan"
            )
            .order_by(
                "-created_at"
            )
        )


# ============================================================
# CREATE PROPERTY SECURITY
# ============================================================

class PropertySecurityCreateView(
    generics.CreateAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = PropertySecuritySerializer

    def perform_create(
        self,
        serializer
    ):

        serializer.save(
            user=self.request.user
        )


# ============================================================
# PROPERTY SECURITY DETAIL
# ============================================================

class PropertySecurityDetailView(
    generics.RetrieveAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = PropertySecuritySerializer

    lookup_field = "id"

    def get_queryset(self):

        return (
            PropertySecurity.objects
            .filter(
                user=self.request.user
            )
            .select_related(
                "plan"
            )
        )


# ============================================================
# INSPECTIONS
# ============================================================

class InspectionListView(
    generics.ListAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = InspectionSerializer

    def get_queryset(self):

        return (
            Inspection.objects
            .filter(
                security__user=self.request.user
            )
            .select_related(
                "security",
                "security__plan"
            )
            .order_by(
                "-inspection_date",
                "-inspection_time"
            )
        )


# ============================================================
# PROFILE SERIALIZER
# ============================================================

class ProfileSerializer(
    serializers.ModelSerializer
):
    """Name and display time zone are editable here.

    The sign-in e-mail and the mobile number are read-only: each can only be
    changed through its OTP-verified flow (``/api/accounts/email-change/``,
    ``/api/accounts/phone/``) so an account can never be moved to an address
    or number its owner has not proven they control. A request that still
    sends ``mobile_number`` is accepted only when it is unchanged (the
    profile form posts the whole object); a different value is refused with a
    pointer to the verified flow instead of being silently ignored.
    """

    # Frontend uses mobile_number. Database User model uses mobile.
    mobile_number = serializers.CharField(
        source="mobile",
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=32,
    )

    class Meta:

        model = User

        fields = [
            "id",
            "username",
            "email",
            "name",
            "mobile_number",
            "phone_country",
            "phone_verified",
            "email_verified",
            "timezone",
            "role",
            "is_verified",
        ]

        read_only_fields = [
            "id",
            "username",
            "email",
            "phone_country",
            "phone_verified",
            "email_verified",
            "role",
            "is_verified",
        ]

    def validate_name(self, value):
        value = (value or "").strip()
        if len(value) < 2:
            raise serializers.ValidationError("Please enter your full name.")
        return value

    def validate_timezone(self, value):
        from accounts.serializers import validate_timezone_name

        return validate_timezone_name(value)

    def validate_mobile_number(self, value):
        from accounts.phone import try_normalize_legacy

        current = (self.instance.mobile if self.instance else None) or ""
        raw = (value or "").strip()
        normalized = try_normalize_legacy(raw) if raw else None
        if raw == current or (normalized and normalized.e164 == current):
            return current or None
        raise serializers.ValidationError(
            "To change your mobile number, verify the new number with the "
            "SMS code (Profile > Mobile number)."
        )

    def update(self, instance, validated_data):
        changed = []
        for field in ("name", "timezone"):
            if field in validated_data and getattr(instance, field) != validated_data[field]:
                setattr(instance, field, validated_data[field])
                changed.append(field)
        if changed:
            instance.save(update_fields=changed)
        return instance


# ============================================================
# PROFILE
# GET  /api/dashboard/profile/
# PUT  /api/dashboard/profile/
# ============================================================

class ProfileView(
    generics.RetrieveUpdateAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = ProfileSerializer

    def get_object(self):

        return self.request.user

    def perform_update(self, serializer):
        instance = serializer.instance
        before = {
            "name": instance.name,
            "email": instance.email,
            "mobile": instance.mobile,
            "timezone": instance.timezone,
        }
        user = serializer.save()

        changed = [
            field for field, old in before.items()
            if getattr(user, field) != old
        ]
        if changed:
            log_security_event(
                "profile_update", request=self.request, user=user,
                fields=",".join(changed),
            )
            email_events.send_profile_updated(user, changed_fields=changed)


# ============================================================
# CHANGE PASSWORD
# POST /api/dashboard/change-password/
# ============================================================

class ChangePasswordSerializer(
    serializers.Serializer
):

    old_password = serializers.CharField(
        write_only=True
    )

    new_password = serializers.CharField(
        write_only=True
    )

    confirm_password = serializers.CharField(
        write_only=True
    )

    def validate(self, attrs):

        user = self.context[
            "request"
        ].user

        if not user.check_password(
            attrs["old_password"]
        ):

            raise serializers.ValidationError({
                "old_password":
                    "Current password is incorrect."
            })

        if (
            attrs["new_password"]
            !=
            attrs["confirm_password"]
        ):

            raise serializers.ValidationError({
                "confirm_password":
                    "Passwords do not match."
            })

        if (
            attrs["old_password"]
            ==
            attrs["new_password"]
        ):

            raise serializers.ValidationError({
                "new_password":
                    "New password must be different from the current password."
            })

        # Same policy as registration / password reset
        # (settings.AUTH_PASSWORD_VALIDATORS).
        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError as DjangoValidationError

        try:
            validate_password(attrs["new_password"], user=user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)})

        return attrs


class ChangePasswordView(
    APIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    def post(
        self,
        request
    ):

        serializer = ChangePasswordSerializer(
            data=request.data,
            context={
                "request": request
            }
        )

        serializer.is_valid(
            raise_exception=True
        )

        user = request.user

        user.set_password(
            serializer.validated_data[
                "new_password"
            ]
        )

        user.save()

        update_session_auth_hash(
            request,
            user
        )

        # Revoke every outstanding refresh token so other sessions are
        # forced to re-authenticate with the new password.
        revoke_all_refresh_tokens(user)

        ip = getattr(request, "client_ip", "") or request.META.get("REMOTE_ADDR", "")
        log_security_event("password_change", request=request, user=user, outcome="ok")
        email_events.send_password_changed(user, ip=ip or "unknown")

        return Response(
            {
                "message":
                    "Password changed successfully."
            },
            status=status.HTTP_200_OK
        )


# ============================================================
# SAVED PROPERTIES
# ============================================================

class SavedPropertyPagination(PageNumberPagination):
    """Default page size unchanged; ?page_size= up to 100 lets property
    cards know which listings are saved in one request."""

    page_size_query_param = "page_size"
    max_page_size = 100


class SavedPropertyListCreateView(
    PropertyContextMixin,
    generics.ListCreateAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = SavedPropertySerializer
    pagination_class = SavedPropertyPagination

    def get_queryset(self):

        return SavedProperty.objects.filter(
            user=self.request.user
        ).order_by(
            "-created_at"
        )

    def perform_create(
        self,
        serializer
    ):

        serializer.save(
            user=self.request.user
        )


class SavedPropertyDeleteView(
    generics.DestroyAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = SavedPropertySerializer

    lookup_field = "id"

    def get_queryset(self):

        return SavedProperty.objects.filter(
            user=self.request.user
        )


# ============================================================
# NOTIFICATIONS
# ============================================================

class NotificationListView(
    generics.ListAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = NotificationSerializer

    def get_queryset(self):

        return Notification.objects.filter(
            user=self.request.user
        ).order_by(
            "-created_at"
        )


class NotificationReadView(
    APIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    def patch(
        self,
        request,
        id
    ):

        try:

            notification = (
                Notification.objects.get(
                    id=id,
                    user=request.user
                )
            )

        except Notification.DoesNotExist:

            return Response(
                {
                    "detail":
                        "Notification not found."
                },
                status=status.HTTP_404_NOT_FOUND
            )

        notification.is_read = True

        notification.save(
            update_fields=[
                "is_read"
            ]
        )

        return Response(
            NotificationSerializer(
                notification
            ).data,
            status=status.HTTP_200_OK
        )


class NotificationReadAllView(
    APIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    def patch(
        self,
        request
    ):
        return self._mark_all(request)

    # POST is accepted as an alias (older clients / docs used POST).
    def post(self, request):
        return self._mark_all(request)

    def _mark_all(self, request):

        updated_count = (
            Notification.objects
            .filter(
                user=request.user,
                is_read=False
            )
            .update(
                is_read=True
            )
        )

        return Response(
            {
                "message":
                    "All notifications marked as read.",
                "updated_count":
                    updated_count,
            },
            status=status.HTTP_200_OK
        )


# ============================================================
# ORDERS
#
# IMPORTANT:
# This uses security.SecurityOrder.
# Dashboard does NOT have SecurityOrder model.
#
# GET  /api/dashboard/orders/
# POST /api/dashboard/orders/
# ============================================================

class OrderListCreateView(
    generics.ListCreateAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    def get_serializer_class(self):

        if self.request.method == "POST":

            return SecurityOrderCreateSerializer

        return SecurityOrderSerializer

    def get_queryset(self):

        return (
            SecurityOrder.objects
            .filter(
                user=self.request.user
            )
            .select_related(
                "plan"
            )
            .order_by(
                "-created_at"
            )
        )

    def create(self, request, *args, **kwargs):

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = serializer.save()

        log_security_event(
            "order_create", request=request, user=request.user, order_id=order.order_id
        )
        email_events.send_order_created(order)

        try:
            Notification.objects.create(
                user=order.user,
                title="Security order created",
                message=f"Order {order.order_id} was created and is awaiting payment.",
                notification_type="order",
            )
        except Exception:  # pragma: no cover
            logger.exception("failed to create dashboard order notification")

        return Response(
            SecurityOrderSerializer(order, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


# ============================================================
# ORDER DETAIL
# ============================================================

class OrderDetailView(
    generics.RetrieveAPIView
):

    permission_classes = [
        permissions.IsAuthenticated
    ]

    serializer_class = SecurityOrderSerializer

    lookup_field = "id"

    def get_queryset(self):

        return (
            SecurityOrder.objects
            .filter(
                user=self.request.user
            )
            .select_related(
                "plan"
            )
        )


# ============================================================
# PUBLIC ENQUIRY  (Home Page contact form)
#
# POST /api/dashboard/enquiries/
# - no auth (public marketing form)
# - rate limited (scope "enquiry")
# - server-side validation
# - stores the lead + notifies the support inbox only
# ============================================================

class EnquiryCreateView(generics.CreateAPIView):

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "enquiry"
    serializer_class = EnquirySerializer

    def perform_create(self, serializer):
        ip = getattr(self.request, "client_ip", "") or self.request.META.get(
            "REMOTE_ADDR", ""
        )
        enquiry = serializer.save(source_ip=ip or "")

        log_security_event(
            "enquiry_submitted", request=self.request,
            interest=enquiry.interest,
        )
        # Notifies the configured support address only (never the submitter).
        email_events.send_enquiry_received(enquiry)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        return Response(
            {"detail": "Thank you. Your enquiry has been received."},
            status=status.HTTP_201_CREATED,
        )


# ============================================================
# DASHBOARD SUMMARY
#
# GET /api/dashboard/summary/
#
# One call that powers the three dashboard sections. Every number is
# scoped to request.user and comes straight from the canonical models -
# Properties, Verification (derived from Property state) and Secure
# Property are reported separately and never conflated.
# ============================================================

class DashboardSummaryView(APIView):

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from security.models import SecurityAssessment

        user = request.user
        props = list(
            Property.objects.filter(owner=user)
            .prefetch_related("documents")
            .order_by("-created_at")
        )

        def count(status_value):
            return sum(1 for p in props if p.verification_status == status_value)

        properties_block = {
            "total": len(props),
            "not_requested": count("not_requested"),
            "approved": count("approved"),
            "pending": count("pending"),
            "in_review": count("in_review"),
            "rejected": count("rejected"),
        }

        # Verification section: same rows, framed as a review pipeline, plus
        # the newest property's derived timeline for the tracker card.
        docs_received = sum(
            1 for p in props
            if p.documents.exists()
            and all(d.status != "uploaded" for d in p.documents.all())
        )
        latest = props[0] if props else None
        verification_block = {
            # Verification is opt-in: only listings the owner submitted.
            "submitted": len(props) - properties_block["not_requested"],
            "not_requested": properties_block["not_requested"],
            "documents_received": docs_received,
            "in_verification": properties_block["in_review"],
            "approved": properties_block["approved"],
            "rejected": properties_block["rejected"],
            "latest": None if latest is None else {
                "property_id": latest.id,
                "title": latest.title,
                "verification_status": latest.verification_status,
                "timeline": latest.verification_timeline(),
            },
        }

        from security.selectors import protected_property_ids

        assessments = list(
            SecurityAssessment.objects.filter(user=user).only("status")
        )
        orders = list(
            SecurityOrder.objects.filter(user=user).only("status", "payment_status")
        )
        protected = len(protected_property_ids(user))
        secure_block = {
            "protected": protected,
            "assessment_pending": sum(
                1 for a in assessments
                if a.status in SecurityAssessment.OPEN_STATUSES
            ),
            "assessment_completed": sum(
                1 for a in assessments if a.status == "completed"
            ),
            "payment_pending": sum(
                1 for o in orders
                if o.payment_status != "paid" and o.status != "cancelled"
            ),
            "active_protection": protected,
        }

        from properties.services import PropertyPostingEntitlementService

        entitlement = PropertyPostingEntitlementService.evaluate(user)
        membership_block = {
            "free_limit": entitlement.free_limit,
            "free_used": entitlement.free_used,
            "free_remaining": entitlement.free_remaining,
            "can_post_property": entitlement.allowed,
            "has_marketplace_membership": entitlement.has_marketplace_membership,
        }

        # -- Homlyo-2 Phase 3: overview blocks --------------------------
        listings_block = {
            "by_purpose": {
                key: sum(1 for p in props if p.purpose == key)
                for key in ("sale", "rent", "lease", "use")
            },
            "by_status": {
                key: sum(1 for p in props if p.status == key)
                for key in ("available", "sold", "rented")
            },
        }

        from django.db.models import Count

        from properties.models import PropertyEnquiry

        enquiry_totals = PropertyEnquiry.objects.aggregate(
            received=Count("id", filter=Q(recipient=user)),
            received_new=Count("id", filter=Q(recipient=user, status="new")),
            sent=Count("id", filter=Q(sender=user)),
        )
        saved_qs = SavedProperty.objects.filter(user=user)

        return Response({
            "properties": properties_block,
            "verification": verification_block,
            "secure_property": secure_block,
            "membership": membership_block,
            "listings": listings_block,
            "enquiries": enquiry_totals,
            "saved": {"total": saved_qs.count()},
            "recent_activity": _recent_activity(user, props, saved_qs),
        })


RECENT_ACTIVITY_LIMIT = 8


# ============================================================
# PROPERTY SERVICES (Homlyo-2 Phase 4)
#
# GET /api/dashboard/property-services/
#
# For each of the caller's own listings: the real verification state, the
# latest security assessment and whether protection is active or awaiting
# payment - so the dashboard can show statuses and offer only the next
# steps the backend genuinely supports. Owner-scoped; read-only.
# ============================================================

class PropertyServicesView(APIView):

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from payments.factory import payments_enabled
        from security.models import SecurityAssessment
        from security.selectors import protected_property_ids

        user = request.user
        props = list(
            Property.objects.filter(owner=user)
            .order_by("-created_at")
            .only("id", "title", "city", "state", "verification_status", "is_verified",
                  "property_type", "purpose", "created_at")
        )
        ids = [p.id for p in props]
        protected = protected_property_ids(user, ids)

        latest_assessment = {}
        for a in (SecurityAssessment.objects.filter(user=user, property_id__in=ids)
                  .select_related("recommended_plan").order_by("-created_at")):
            latest_assessment.setdefault(a.property_id, a)

        awaiting_payment = set(
            SecurityOrder.objects.filter(user=user, property_id__in=ids)
            .exclude(payment_status="paid").exclude(status="cancelled")
            .values_list("property_id", flat=True)
        )

        rows = []
        for p in props:
            a = latest_assessment.get(p.id)
            assessment = None if a is None else {
                "id": a.id,
                "status": a.status,
                "status_display": a.get_status_display(),
                "eligibility": a.eligibility,
                "scheduled_date": a.scheduled_date,
                "recommended_plan": a.recommended_plan.plan_type if a.recommended_plan else None,
                "open": a.status in SecurityAssessment.OPEN_STATUSES,
            }
            rows.append({
                "id": p.id,
                "title": p.title,
                "city": p.city,
                "state": p.state,
                "verification_status": p.verification_status,
                "verification_display": p.get_verification_status_display(),
                "is_verified": p.is_verified,
                "assessment": assessment,
                "protection": {
                    "active": p.id in protected,
                    "awaiting_payment": p.id in awaiting_payment,
                },
                "can_request_verification": p.verification_status == "not_requested",
                "can_request_assessment": p.id not in protected and not (assessment and assessment["open"]),
            })
        return Response({"payments_enabled": payments_enabled(), "properties": rows})


def _recent_activity(user, props, saved_qs):
    """The user's latest marketplace events, newest first: listings they
    posted, enquiries they received or sent, and properties they saved.
    Built from stored records only - nothing is synthesised. Only titles
    and the other party's display name are included (no contact details).
    """
    from properties.models import PropertyEnquiry

    limit = RECENT_ACTIVITY_LIMIT
    events = [
        {
            "type": "listing_created",
            "title": p.title,
            "detail": f"Listed for {p.get_purpose_display().lower()}"
            if p.purpose in ("sale", "rent", "lease") else "Listed",
            "at": p.created_at,
            "property_id": p.id,
        }
        for p in props[:limit]
    ]

    enquiries = (
        PropertyEnquiry.objects.filter(Q(recipient=user) | Q(sender=user))
        .select_related("sender", "recipient")
        .order_by("-created_at")[:limit]
    )
    for e in enquiries:
        received = e.recipient_id == user.id
        other = e.sender if received else e.recipient
        name = (getattr(other, "name", "") or "").strip() or "HOMLYO member"
        events.append({
            "type": "enquiry_received" if received else "enquiry_sent",
            "title": e.property_title,
            "detail": f"Enquiry from {name}" if received else "You sent an enquiry",
            "at": e.created_at,
            "property_id": e.property_id,
            "enquiry_id": e.id,
        })

    saved_rows = list(saved_qs.order_by("-created_at")[:limit])
    titles = Property.objects.in_bulk({r.property_id for r in saved_rows})
    for r in saved_rows:
        prop = titles.get(r.property_id)
        events.append({
            "type": "property_saved",
            "title": prop.title if prop else "A listing that is no longer available",
            "detail": "Saved to your shortlist",
            "at": r.created_at,
            "property_id": r.property_id if prop else None,
        })

    events.sort(key=lambda ev: ev["at"], reverse=True)
    return events[:limit]
