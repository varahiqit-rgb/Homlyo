import logging

from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAssessmentManager
from accounts.security import log_security_event
from emails import events as email_events

from .models import (
    SecurityPlan,
    SecurityOrder,
    SecurityVisit,
    SecurityAssessment,
)
from .serializers import (
    SecurityPlanSerializer,
    SecurityOrderSerializer,
    SecurityOrderCreateSerializer,
    SecurityAssessmentSerializer,
    SecurityAssessmentCreateSerializer,
    SecurityAssessmentDecisionSerializer,
)

logger = logging.getLogger("homlyo")


# ============================================================
# SECURITY ORDER PAYMENT  (legacy sandbox endpoint)
#
# POST /api/security/orders/<order_id>/payment/
#
# Kept for backwards compatibility with the existing frontend.  It now
# runs the full server-side payment pipeline (payments app): a real
# PaymentTransaction is created, the amount is enforced, the result is
# idempotent and a receipt email is sent.  Only available with the
# sandbox ("mock") provider - a live provider must use the
# /api/payments/orders/<id>/initiate + /verify flow.
# ============================================================

class SecurityOrderPaymentView(APIView):

    permission_classes = [IsAuthenticated]
    throttle_scope = "payment"

    def post(self, request, order_id):
        from payments import services as payment_services

        order = get_object_or_404(
            SecurityOrder.objects.select_related("plan", "user"),
            order_id=order_id,
            user=request.user,
        )

        if order.payment_status == "paid":
            return Response(
                {
                    "message": "Payment already completed.",
                    "order": SecurityOrderSerializer(order, context={"request": request}).data,
                },
                status=status.HTTP_200_OK,
            )

        simulate = "failure" if str(request.data.get("simulate")) == "failure" else "success"
        order = payment_services.sandbox_pay(order, request=request, simulate=simulate)

        return Response(
            {
                "message": "Payment successful.",
                "order": SecurityOrderSerializer(order, context={"request": request}).data,
            },
            status=status.HTTP_200_OK,
        )


# ============================================================
# SECURITY PLANS
# GET /api/security/plans/
# ============================================================

class SecurityPlanListView(generics.ListAPIView):

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = SecurityPlanSerializer

    def get_queryset(self):
        return SecurityPlan.objects.filter(is_active=True).order_by("price")


# ============================================================
# SECURITY ORDERS
# GET  /api/security/orders/
# POST /api/security/orders/
# ============================================================

class SecurityOrderListCreateView(generics.ListCreateAPIView):

    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.request.method == "POST":
            return SecurityOrderCreateSerializer
        return SecurityOrderSerializer

    def get_queryset(self):
        return (
            SecurityOrder.objects.filter(user=self.request.user)
            .select_related("plan")
            .order_by("-created_at")
        )

    def create(self, request, *args, **kwargs):
        from payments.factory import ensure_payments_enabled

        # An order only exists to be paid: with payments switched off none
        # is created (503), so no "awaiting payment" orders or e-mails pile up.
        ensure_payments_enabled()
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = serializer.save()

        log_security_event(
            "order_create", request=request, user=request.user, order_id=order.order_id
        )
        email_events.send_order_created(order)
        self._notify(order.user, "order", "Security order created",
                     f"Order {order.order_id} was created and is awaiting payment.")

        response_serializer = SecurityOrderSerializer(order, context={"request": request})
        return Response(response_serializer.data, status=status.HTTP_201_CREATED)

    @staticmethod
    def _notify(user, notification_type, title, message):
        try:
            from dashboard.models import Notification

            Notification.objects.create(
                user=user, title=title, message=message,
                notification_type=notification_type,
            )
        except Exception:  # pragma: no cover
            logger.exception("failed to create order notification")


# ============================================================
# SECURITY ORDER DETAIL
# GET /api/security/orders/<order_id>/
# ============================================================

class SecurityOrderDetailView(generics.RetrieveAPIView):

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = SecurityOrderSerializer
    lookup_field = "order_id"
    lookup_url_kwarg = "order_id"

    def get_queryset(self):
        return (
            SecurityOrder.objects.filter(user=self.request.user).select_related("plan")
        )


# ============================================================
# SECURITY VISITS
# GET /api/security/visits/
# ============================================================

class SecurityVisitListView(generics.ListAPIView):
    """The caller's own security visits, with inspection report and photos."""

    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        from .visits import VisitSerializer

        return VisitSerializer

    def get_queryset(self):
        return (
            SecurityVisit.objects.filter(security_order__user=self.request.user)
            .select_related("security_order", "security_order__plan")
            .prefetch_related("photos")
            .order_by("-visit_date", "-start_time")
        )


# ============================================================
# SECURE PROPERTY - ASSESSMENTS
#
# GET  /api/security/assessments/         -> my assessments
# POST /api/security/assessments/         -> start an assessment
# GET  /api/security/assessments/<id>/    -> one (scoped to me)
# ============================================================

class SecurityAssessmentListCreateView(generics.ListCreateAPIView):

    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.request.method == "POST":
            return SecurityAssessmentCreateSerializer
        return SecurityAssessmentSerializer

    def get_queryset(self):
        return (
            SecurityAssessment.objects.filter(user=self.request.user)
            .select_related("recommended_plan")
            .order_by("-created_at")
        )

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        assessment = serializer.save()

        log_security_event(
            "security_assessment_start", request=request, user=request.user,
            assessment_id=assessment.id, property_id=assessment.property_id,
        )
        try:
            from dashboard.models import Notification

            Notification.objects.create(
                user=request.user,
                title="Security assessment started",
                message="We'll review the property and recommend a protection plan.",
                notification_type="security",
            )
        except Exception:  # pragma: no cover
            logger.exception("failed to create assessment notification")

        return Response(
            SecurityAssessmentSerializer(assessment, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class SecurityAssessmentDetailView(generics.RetrieveAPIView):

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = SecurityAssessmentSerializer
    lookup_field = "id"

    def get_queryset(self):
        return SecurityAssessment.objects.filter(
            user=self.request.user
        ).select_related("recommended_plan")


# ============================================================
# SECURE PROPERTY - ASSESSMENT ADMIN QUEUE + DECISIONS
#
# GET  /api/security/assessments/admin/          -> every open assessment
# POST /api/security/assessments/<id>/decision/   -> schedule/start/complete/cancel
#
# The Secure Property module's inspection workflow: an assessment starts at
# "requested" and can only advance from here - the raw Django admin remains
# usable as a fallback, but this is the wired API path the frontend uses.
# ============================================================

class SecurityAssessmentAdminListView(generics.ListAPIView):
    """All assessments (not scoped to the caller) for the security team
    (admin or security executive)."""

    permission_classes = [IsAssessmentManager]
    serializer_class = SecurityAssessmentSerializer

    def get_queryset(self):
        from memberships.services import priority_subquery

        qs = SecurityAssessment.objects.select_related("recommended_plan", "user").annotate(
            priority=priority_subquery("user", service="protection"),
        )
        status_param = self.request.query_params.get("status")
        if status_param in dict(SecurityAssessment.STATUS_CHOICES):
            qs = qs.filter(status=status_param)
        # Protection-membership holders first (their priority benefit).
        return qs.order_by("-priority", "-created_at")


class SecurityAssessmentDecisionView(APIView):
    """Security team: advance an assessment (schedule / start / complete / cancel)."""

    permission_classes = [IsAssessmentManager]

    STATUS_NOTIFICATIONS = {
        "scheduled": "Inspection scheduled",
        "in_progress": "Inspection in progress",
        "completed": "Assessment completed",
        "cancelled": "Assessment cancelled",
    }

    def post(self, request, id):
        assessment = get_object_or_404(
            SecurityAssessment.objects.select_related("recommended_plan"), id=id
        )
        serializer = SecurityAssessmentDecisionSerializer(
            data=request.data, context={"assessment": assessment}
        )
        serializer.is_valid(raise_exception=True)
        decision = serializer.validated_data["decision"]
        assessment = serializer.save()

        log_security_event(
            "security_assessment_decision", request=request, user=request.user,
            assessment_id=assessment.id, decision=decision, new_status=assessment.status,
        )
        title = self.STATUS_NOTIFICATIONS.get(assessment.status, "Assessment updated")
        message = (
            f"Your property protection assessment is now "
            f"{assessment.get_status_display()}."
        )
        if assessment.status == "completed":
            if assessment.eligibility == "eligible":
                plan = assessment.recommended_plan
                message += (
                    f" Your property is eligible for protection"
                    f"{f' - we recommend the {plan.name} plan' if plan else ''}."
                )
            else:
                message += " Unfortunately the property is not eligible for protection."
        try:
            from dashboard.models import Notification

            Notification.objects.create(
                user=assessment.user, title=title, message=message,
                notification_type="security",
            )
        except Exception:  # pragma: no cover
            logger.exception("failed to create assessment decision notification")
        email_events.send_assessment_update(assessment, title=title, message=message)

        return Response(
            SecurityAssessmentSerializer(assessment, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


# ============================================================
# SECURE PROPERTY - ELIGIBLE PROPERTIES
#
# GET /api/security/eligible-properties/
#
# The "select a property" step of the Secure Property flow: the caller's
# own properties, each annotated with whether it already has an active
# protection or an open assessment.
# ============================================================

class EligiblePropertiesView(APIView):

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from properties.models import Property

        from .selectors import protected_property_ids

        owned = list(
            Property.objects.filter(owner=request.user).order_by("-created_at")
        )
        ids = [p.id for p in owned]

        active_ids = protected_property_ids(request.user, ids)
        assessing_ids = set(
            SecurityAssessment.objects.filter(
                user=request.user,
                property_id__in=ids,
                status__in=SecurityAssessment.OPEN_STATUSES,
            ).values_list("property_id", flat=True)
        )

        data = [
            {
                "id": p.id,
                "title": p.title,
                "city": p.city,
                "state": p.state,
                "is_verified": p.is_verified,
                "verification_status": p.verification_status,
                "has_active_security": p.id in active_ids,
                "assessment_in_progress": p.id in assessing_ids,
                # Eligible to *start* securing = owned & not already protected.
                "eligible": p.id not in active_ids,
            }
            for p in owned
        ]
        return Response(data)
