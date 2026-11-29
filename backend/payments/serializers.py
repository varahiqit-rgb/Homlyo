from rest_framework import serializers


class PaymentVerifySerializer(serializers.Serializer):
    """Payload the browser returns after the gateway checkout step."""

    provider_payment_id = serializers.CharField(max_length=128)
    signature = serializers.CharField(max_length=512)


class SandboxPaySerializer(serializers.Serializer):
    """Legacy single-call sandbox endpoint (mock provider only)."""

    simulate = serializers.ChoiceField(
        choices=["success", "failure"], default="success", required=False
    )


class RefundCreateSerializer(serializers.Serializer):
    """Staff refund request. ``reference`` is an order id (SEC-...) or a
    membership checkout id (MEM-...). ``amount`` is optional; if given it
    must equal the captured amount (partial refunds are not supported)."""

    reference = serializers.CharField(max_length=50)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False)
    reason = serializers.CharField(max_length=255, required=False, allow_blank=True)


class PaymentRefundSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    reference = serializers.CharField(source="transaction.reference", read_only=True)
    kind = serializers.CharField(source="transaction.kind", read_only=True)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    currency = serializers.CharField(read_only=True)
    status = serializers.CharField(read_only=True)
    provider = serializers.CharField(read_only=True)
    provider_refund_id = serializers.CharField(read_only=True)
    reason = serializers.CharField(read_only=True)
    error_reason = serializers.CharField(read_only=True)
    requested_by = serializers.CharField(source="requested_by.email", read_only=True, default=None)
    created_at = serializers.DateTimeField(read_only=True)
    processed_at = serializers.DateTimeField(read_only=True)


class PaymentTransactionSerializer(serializers.Serializer):
    """Read-only projection of a PaymentTransaction for the user's
    payment history. Never exposes signatures, secrets or raw provider
    payloads."""

    id = serializers.IntegerField(read_only=True)
    kind = serializers.CharField(read_only=True)  # security_order | membership
    # Order id (SEC-...) or membership checkout id (MEM-...).
    order_id = serializers.CharField(source="reference", read_only=True)
    order_status = serializers.SerializerMethodField()
    plan_name = serializers.SerializerMethodField()
    provider = serializers.CharField(read_only=True)
    mode = serializers.CharField(read_only=True)
    provider_payment_id = serializers.CharField(read_only=True)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    currency = serializers.CharField(read_only=True)
    status = serializers.CharField(read_only=True)
    error_reason = serializers.CharField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    captured_at = serializers.DateTimeField(read_only=True)

    # Latest refund of this payment, if any: requested | pending | processed | failed
    refund_status = serializers.SerializerMethodField()

    def get_refund_status(self, obj):
        refunds = list(obj.refunds.all())
        if not refunds:
            return None
        return max(refunds, key=lambda r: r.created_at).status

    def get_order_status(self, obj):
        if obj.membership_checkout_id:
            return obj.membership_checkout.status
        return obj.order.status if obj.order_id else ""

    def get_plan_name(self, obj):
        payable = obj.membership_checkout if obj.membership_checkout_id else obj.order
        plan = getattr(payable, "plan", None)
        return plan.name if plan else ""
