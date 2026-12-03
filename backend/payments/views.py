import logging

from django.shortcuts import get_object_or_404
from rest_framework import generics, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdminRole
from security.models import SecurityOrder
from security.serializers import SecurityOrderSerializer

from . import services
from .models import PaymentTransaction
from .serializers import (
    PaymentRefundSerializer,
    PaymentTransactionSerializer,
    RefundCreateSerializer,
    PaymentVerifySerializer,
    SandboxPaySerializer,
)

logger = logging.getLogger("homlyo")


def _get_owned_order(request, order_id):
    """Fetch an order that belongs to the caller (prevents IDOR)."""
    return get_object_or_404(
        SecurityOrder.objects.select_related("plan", "user"),
        order_id=order_id,
        user=request.user,
    )


class PaymentConfigView(APIView):
    """GET /api/payments/config/ - which provider/mode is active.

    Public values only (provider name, mode, currency, publishable key id);
    lets the checkout pages choose between the sandbox buttons and the live
    gateway window before any order is initiated. ``enabled`` is false when
    payments are switched off (PAYMENT_PROVIDER=disabled), e.g.
    ``{"provider": "disabled", "enabled": false, "mode": "disabled",
    "currency": "INR"}``.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from django.conf import settings

        from .factory import get_provider, payments_enabled

        provider = get_provider()
        enabled = payments_enabled()
        return Response({
            **provider.public_config(),
            "provider": provider.name,
            "enabled": enabled,
            "mode": settings.PAYMENTS.get("MODE", "test") if enabled else "disabled",
            "currency": settings.PAYMENTS.get("CURRENCY", "INR"),
        })


class PaymentInitiateView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "payment"

    def post(self, request, order_id):
        order = _get_owned_order(request, order_id)
        data = services.initiate_payment(order, request=request)
        return Response(data, status=status.HTTP_200_OK)


class PaymentVerifyView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "payment"

    def post(self, request, order_id):
        order = _get_owned_order(request, order_id)
        serializer = PaymentVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        order = services.verify_and_capture(
            order,
            provider_payment_id=serializer.validated_data["provider_payment_id"],
            signature=serializer.validated_data["signature"],
            request=request,
        )
        return Response(
            {
                "message": "Payment verified successfully.",
                "order": SecurityOrderSerializer(order, context={"request": request}).data,
            },
            status=status.HTTP_200_OK,
        )


class PaymentCancelView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "payment"

    def post(self, request, order_id):
        order = _get_owned_order(request, order_id)
        order = services.cancel_payment(order, request=request)
        return Response(
            {
                "message": "Order cancelled.",
                "order": SecurityOrderSerializer(order, context={"request": request}).data,
            },
            status=status.HTTP_200_OK,
        )


class SandboxPaymentView(APIView):
    """
    Legacy convenience endpoint kept for the current frontend flow.
    Mock/sandbox provider only. Runs the full server-side
    initiate -> verify -> capture pipeline in one call.
    """

    permission_classes = [IsAuthenticated]
    throttle_scope = "payment"

    def post(self, request, order_id):
        order = _get_owned_order(request, order_id)

        if order.payment_status == "paid":
            return Response(
                {
                    "message": "Payment already completed.",
                    "order": SecurityOrderSerializer(order, context={"request": request}).data,
                },
                status=status.HTTP_200_OK,
            )

        serializer = SandboxPaySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        order = services.sandbox_pay(
            order, request=request, simulate=serializer.validated_data.get("simulate", "success")
        )
        return Response(
            {
                "message": "Payment successful.",
                "order": SecurityOrderSerializer(order, context={"request": request}).data,
            },
            status=status.HTTP_200_OK,
        )


class PaymentWebhookView(APIView):
    """Provider -> server callback. Authenticated by signature only."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_scope = "payment_webhook"

    def post(self, request):
        result = services.handle_webhook(request)
        return Response(result, status=status.HTTP_200_OK)


class MyPaymentsView(generics.ListAPIView):
    """GET /api/payments/mine/ - the caller's payment history.

    Read-only and strictly scoped to ``request.user``; the serializer
    never exposes signatures, secrets or raw provider payloads.
    """

    permission_classes = [IsAuthenticated]
    serializer_class = PaymentTransactionSerializer

    def get_queryset(self):
        return (
            PaymentTransaction.objects.filter(user=self.request.user)
            .select_related(
                "order", "order__plan", "membership_checkout", "membership_checkout__plan",
            )
            .prefetch_related("refunds")
            .order_by("-created_at")
        )


class RefundListCreateView(APIView):
    """Staff-only refunds.

    GET  /api/payments/refunds/   -> all refunds, newest first (paginated)
    POST /api/payments/refunds/   {reference, amount?, reason?}
         optional header  Idempotency-Key: <client-generated id>

    Full refunds only. 201 on a new refund, 200 when the same
    Idempotency-Key is replayed, 409 when the payment already has a refund,
    400 for invalid state/amount, 404 for an unknown reference.
    """

    permission_classes = [IsAdminRole]
    throttle_scope = "payment"

    def get(self, request):
        from rest_framework.pagination import PageNumberPagination

        from .models import PaymentRefund

        qs = PaymentRefund.objects.select_related(
            "transaction__order", "transaction__membership_checkout", "requested_by",
        ).order_by("-created_at")
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(PaymentRefundSerializer(page, many=True).data)

    def post(self, request):
        from django.http import Http404

        from memberships.models import MembershipCheckout

        from .models import PaymentRefund
        from .refunds import refund_payable

        serializer = RefundCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reference = serializer.validated_data["reference"].strip()

        target = (
            SecurityOrder.objects.filter(order_id=reference).first()
            or MembershipCheckout.objects.filter(checkout_id=reference).first()
        )
        if target is None:
            raise Http404

        key = request.headers.get("Idempotency-Key", "")
        replay = bool(key) and PaymentRefund.objects.filter(
            idempotency_key=f"refund:{key.strip()[:100]}"
        ).exists()
        refund = refund_payable(
            target,
            requested_by=request.user,
            reason=serializer.validated_data.get("reason", ""),
            amount=serializer.validated_data.get("amount"),
            idempotency_key=key or None,
            request=request,
        )
        return Response(
            PaymentRefundSerializer(refund).data,
            status=status.HTTP_200_OK if replay else status.HTTP_201_CREATED,
        )
