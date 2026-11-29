import secrets

from django.conf import settings
from django.db import models
from django.utils import timezone


# ============================================================
# MEMBERSHIP PLAN
#
# One plan can cover any combination of HOMLYO's three services. Every
# entitlement it grants is an explicit field here - never inferred - so the
# frontend can never show a membership as "active" for a service it does
# not actually cover.
# ============================================================

class MembershipPlan(models.Model):

    name = models.CharField(max_length=100)
    description = models.TextField(blank=True)

    price = models.DecimalField(max_digits=10, decimal_places=2)
    duration_months = models.PositiveIntegerField(default=1)

    # Property Marketplace entitlement.
    covers_marketplace = models.BooleanField(default=False)
    # Optional future metering hook (unused for MVP gating - an active
    # membership with covers_marketplace=True currently grants unlimited
    # additional postings while active; see properties.services).
    marketplace_listing_allowance = models.PositiveIntegerField(null=True, blank=True)

    # Property Verification entitlement.
    covers_verification = models.BooleanField(default=False)
    verification_benefit_note = models.CharField(max_length=255, blank=True)

    # Property Protection entitlement.
    covers_protection = models.BooleanField(default=False)
    protection_benefit_note = models.CharField(max_length=255, blank=True)

    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["price"]

    def __str__(self):
        return self.name

    def services_covered(self):
        services = []
        if self.covers_marketplace:
            services.append("marketplace")
        if self.covers_verification:
            services.append("verification")
        if self.covers_protection:
            services.append("protection")
        return services


# ============================================================
# USER MEMBERSHIP
#
# A user's purchased, currently-tracked membership. Never created directly
# by a client - only by memberships.services once a payment is verified.
# ============================================================

class UserMembership(models.Model):

    STATUS_CHOICES = (
        ("active", "Active"),
        ("expired", "Expired"),
        ("cancelled", "Cancelled"),
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships"
    )
    plan = models.ForeignKey(MembershipPlan, on_delete=models.PROTECT, related_name="memberships")

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="active")
    started_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "status"]),
            models.Index(fields=["user", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.user_id}:{self.plan.name}:{self.status}"

    def is_currently_active(self):
        return self.status == "active" and self.expires_at > timezone.now()


# ============================================================
# MEMBERSHIP CHECKOUT
#
# A pending/attempted membership purchase. Mirrors security.SecurityOrder's
# shape (order_id/amount/status/payment_id) so the same sandbox-payment
# pattern applies, plus reminder-tracking fields for abandoned-checkout
# notifications (see memberships.services + the send_membership_reminders
# management command).
# ============================================================

def _checkout_id():
    return "MEM-" + secrets.token_hex(5).upper()


class MembershipCheckout(models.Model):

    STATUS_CHOICES = (
        ("created", "Created"),
        ("payment_pending", "Payment Pending"),
        ("paid", "Paid"),
        ("payment_failed", "Payment Failed"),
        ("cancelled", "Cancelled"),
        ("expired", "Expired"),
        ("refunded", "Refunded"),
        ("refund_failed", "Refund failed"),
    )

    REMINDER_STAGE_CHOICES = (
        ("none", "None"),
        ("first_sent", "First reminder sent"),
        ("second_sent", "Second reminder sent"),
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="membership_checkouts"
    )
    plan = models.ForeignKey(MembershipPlan, on_delete=models.PROTECT, related_name="checkouts")

    checkout_id = models.CharField(max_length=50, unique=True, default=_checkout_id)
    amount = models.DecimalField(max_digits=10, decimal_places=2)

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="created")
    provider_order_id = models.CharField(max_length=128, blank=True)
    payment_id = models.CharField(max_length=150, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    # The UserMembership this purchase created or extended (set on capture);
    # a refund takes this checkout's period back off it.
    membership = models.ForeignKey(
        "UserMembership", on_delete=models.SET_NULL, null=True, blank=True,
        related_name="checkouts",
    )

    # Abandoned-checkout reminder tracking.
    reminder_stage = models.CharField(max_length=20, choices=REMINDER_STAGE_CHOICES, default="none")
    last_reminder_at = models.DateTimeField(null=True, blank=True)
    dismissed_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "-created_at"]),
            models.Index(fields=["status", "reminder_stage"]),
        ]

    # Checkouts still awaiting payment - a new reminder run only ever looks
    # at rows in this state.
    OPEN_STATUSES = ("created", "payment_pending")

    def __str__(self):
        return self.checkout_id
