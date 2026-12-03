from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.security import log_security_event
from properties.services import PropertyPostingEntitlementService

from . import services
from .models import MembershipCheckout, MembershipPlan
from .serializers import (
    MembershipCheckoutCreateSerializer,
    MembershipCheckoutSerializer,
    MembershipPlanSerializer,
    UserMembershipSerializer,
)


# ============================================================
# MEMBERSHIP PLANS
# GET /api/memberships/plans/
# ============================================================

class MembershipPlanListView(generics.ListAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = MembershipPlanSerializer

    def get_queryset(self):
        return MembershipPlan.objects.filter(is_active=True).order_by("price")


# ============================================================
# MY ENTITLEMENTS
# GET /api/memberships/my/
# ============================================================

class MyMembershipView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        entitlement = PropertyPostingEntitlementService.evaluate(user)
        memberships = services.active_memberships(user)
        return Response({
            "free_limit": entitlement.free_limit,
            "free_used": entitlement.free_used,
            "free_remaining": entitlement.free_remaining,
            "can_post_property": entitlement.allowed,
            "has_marketplace_membership": entitlement.has_marketplace_membership,
            "has_verification_membership": services.has_verification_membership(user),
            "has_protection_membership": services.has_protection_membership(user),
            "memberships": UserMembershipSerializer(memberships, many=True).data,
        })


# ============================================================
# CHECKOUT
# ============================================================

class MembershipCheckoutListCreateView(generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return MembershipCheckout.objects.filter(user=self.request.user).select_related("plan")

    def get_serializer_class(self):
        if self.request.method == "POST":
            return MembershipCheckoutCreateSerializer
        return MembershipCheckoutSerializer

    def create(self, request, *args, **kwargs):
        from payments.factory import ensure_payments_enabled

        # A checkout only exists to be paid: none is created (503) while
        # payments are switched off.
        ensure_payments_enabled()
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plan = serializer.context["plan"]
        checkout = services.create_checkout(request.user, plan)
        log_security_event(
            "membership_checkout_create", request=request, user=request.user,
            checkout_id=checkout.checkout_id, plan=plan.name,
        )
        return Response(
            MembershipCheckoutSerializer(checkout).data, status=status.HTTP_201_CREATED
        )


class MembershipCheckoutDetailView(generics.RetrieveAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = MembershipCheckoutSerializer
    lookup_field = "checkout_id"
    lookup_url_kwarg = "checkout_id"

    def get_queryset(self):
        return MembershipCheckout.objects.filter(user=self.request.user).select_related("plan")


class MembershipCheckoutPaymentView(APIView):
    """Sandbox/test payment for a membership checkout - mirrors
    ``security.SecurityOrderPaymentView``.
    """

    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "payment"

    def post(self, request, checkout_id):
        checkout = get_object_or_404(
            MembershipCheckout.objects.select_related("plan", "user"),
            checkout_id=checkout_id, user=request.user,
        )
        if checkout.status == "paid":
            return Response(
                {
                    "message": "Payment already completed.",
                    "checkout": MembershipCheckoutSerializer(checkout).data,
                },
                status=status.HTTP_200_OK,
            )
        simulate = "failure" if str(request.data.get("simulate")) == "failure" else "success"
        checkout = services.sandbox_pay(checkout, request=request, simulate=simulate)
        return Response(
            {
                "message": "Payment successful.",
                "checkout": MembershipCheckoutSerializer(checkout).data,
            },
            status=status.HTTP_200_OK,
        )


class MembershipCheckoutInitiateView(APIView):
    """Start a gateway payment for a checkout (mock or live provider).

    Returns the provider order + browser-safe client config (e.g. the
    Razorpay key id) for the frontend checkout widget.
    """

    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "payment"

    def post(self, request, checkout_id):
        from payments import services as payment_services

        checkout = get_object_or_404(
            MembershipCheckout.objects.select_related("plan", "user"),
            checkout_id=checkout_id, user=request.user,
        )
        return Response(payment_services.initiate_payment(checkout, request=request))


class MembershipCheckoutVerifyView(APIView):
    """Verify the gateway's payment id + signature and activate the membership."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "payment"

    def post(self, request, checkout_id):
        from payments import services as payment_services
        from payments.serializers import PaymentVerifySerializer

        checkout = get_object_or_404(
            MembershipCheckout.objects.select_related("plan", "user"),
            checkout_id=checkout_id, user=request.user,
        )
        serializer = PaymentVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        checkout = payment_services.verify_and_capture(
            checkout,
            provider_payment_id=serializer.validated_data["provider_payment_id"],
            signature=serializer.validated_data["signature"],
            request=request,
        )
        return Response({
            "message": "Payment verified successfully.",
            "checkout": MembershipCheckoutSerializer(checkout).data,
        })


class MembershipCheckoutCancelView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, checkout_id):
        checkout = get_object_or_404(
            MembershipCheckout, checkout_id=checkout_id, user=request.user
        )
        checkout = services.cancel_checkout(checkout, request=request)
        return Response(MembershipCheckoutSerializer(checkout).data)


class MembershipCheckoutDismissView(APIView):
    """Dismiss an abandoned-checkout reminder without cancelling the
    checkout itself - stops future reminders for it.
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, checkout_id):
        checkout = get_object_or_404(
            MembershipCheckout, checkout_id=checkout_id, user=request.user
        )
        if checkout.dismissed_at is None:
            checkout.dismissed_at = timezone.now()
            checkout.save(update_fields=["dismissed_at", "updated_at"])
        return Response(MembershipCheckoutSerializer(checkout).data)
