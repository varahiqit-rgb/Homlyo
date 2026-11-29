from django.conf import settings
from django.db import models
from django.db.models import Q


class PaymentTransaction(models.Model):
    """A single payment attempt (or refund) for exactly one payable:
    a ``security.SecurityOrder`` OR a ``memberships.MembershipCheckout``.

    The row is the authoritative record of what the *server* verified with
    the payment provider - the frontend never writes to it.
    """

    STATUS_CHOICES = (
        ("created", "Created"),
        ("pending", "Pending"),
        ("authorized", "Authorized"),
        ("captured", "Captured"),
        ("failed", "Failed"),
        ("cancelled", "Cancelled"),
        ("refunded", "Refunded"),
    )

    order = models.ForeignKey(
        "security.SecurityOrder",
        on_delete=models.PROTECT,
        related_name="transactions",
        null=True,
        blank=True,
    )
    membership_checkout = models.ForeignKey(
        "memberships.MembershipCheckout",
        on_delete=models.PROTECT,
        related_name="transactions",
        null=True,
        blank=True,
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="payment_transactions",
    )

    provider = models.CharField(max_length=32)
    mode = models.CharField(max_length=10, default="test")

    provider_order_id = models.CharField(max_length=128, blank=True, db_index=True)
    provider_payment_id = models.CharField(max_length=128, blank=True, db_index=True)

    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=8, default="INR")

    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default="created")

    # SHA-256 of the verified signature - never the raw signature/secret.
    signature_digest = models.CharField(max_length=64, blank=True)

    # Guarantees at-most-once processing per logical action.
    idempotency_key = models.CharField(max_length=128, unique=True)

    error_reason = models.CharField(max_length=255, blank=True)
    raw_response = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    captured_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            # At most one successful capture per order (defence in depth
            # on top of the service-layer idempotency guard).
            models.UniqueConstraint(
                fields=["order"],
                condition=Q(status="captured"),
                name="one_capture_per_order",
            ),
            models.UniqueConstraint(
                fields=["membership_checkout"],
                condition=Q(status="captured"),
                name="one_capture_per_membership_checkout",
            ),
            models.CheckConstraint(
                condition=(
                    Q(order__isnull=False, membership_checkout__isnull=True)
                    | Q(order__isnull=True, membership_checkout__isnull=False)
                ),
                name="payment_txn_exactly_one_payable",
            ),
        ]
        indexes = [
            models.Index(fields=["order", "status"]),
            models.Index(fields=["user", "-created_at"]),
        ]

    @property
    def kind(self):
        return "membership" if self.membership_checkout_id else "security_order"

    @property
    def reference(self):
        if self.membership_checkout_id:
            return self.membership_checkout.checkout_id
        return self.order.order_id if self.order_id else ""

    def __str__(self):
        return f"{self.reference}:{self.provider}:{self.status}"


class PaymentRefund(models.Model):
    """A refund of one captured PaymentTransaction.

    Only FULL refunds are supported: the payable (order / membership) is
    cancelled when its refund is accepted. The partial unique constraint
    below allows at most one refund that is not "failed" per captured
    payment, so double clicks, two operators or replays can never refund
    the same payment twice; a failed refund can be retried.
    """

    STATUS_CHOICES = (
        ("requested", "Requested"),       # row written, gateway not yet called
        ("pending", "Pending at gateway"),
        ("processed", "Processed"),
        ("failed", "Failed"),
    )

    transaction = models.ForeignKey(
        PaymentTransaction, on_delete=models.PROTECT, related_name="refunds",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="payment_refunds",
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="refunds_requested",
    )
    provider = models.CharField(max_length=32)
    provider_refund_id = models.CharField(max_length=128, blank=True, db_index=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=8, default="INR")
    reason = models.CharField(max_length=255, blank=True)
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default="requested")
    error_reason = models.CharField(max_length=255, blank=True)
    idempotency_key = models.CharField(max_length=128, unique=True)
    raw_response = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    processed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["transaction"],
                condition=~Q(status="failed"),
                name="one_active_refund_per_payment",
            ),
        ]

    def __str__(self):
        return f"refund:{self.transaction_id}:{self.status}"


class WebhookEvent(models.Model):
    """De-duplication + audit log for inbound provider webhooks."""

    provider = models.CharField(max_length=32)
    event_id = models.CharField(max_length=190)
    event_type = models.CharField(max_length=120, blank=True)
    payload_digest = models.CharField(max_length=64, blank=True)
    received_at = models.DateTimeField(auto_now_add=True)
    processed = models.BooleanField(default=False)
    notes = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["-received_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["provider", "event_id"], name="unique_provider_webhook_event"
            ),
        ]

    def __str__(self):
        return f"{self.provider}:{self.event_type}:{self.event_id}"
