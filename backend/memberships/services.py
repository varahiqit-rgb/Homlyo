"""Membership entitlement checks, checkout lifecycle and reminders.

Payment for a checkout goes through the shared pipeline in
``payments.services`` (initiate -> provider checkout -> verify -> capture,
plus webhooks), so memberships get the same PaymentTransaction records,
signature + amount verification and idempotency as security orders - for
both the mock sandbox and a live gateway. This module only supplies
``activate_membership`` (called by that pipeline once a payment is captured).
"""

from __future__ import annotations

from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from accounts.security import log_security_event

from .models import MembershipCheckout, MembershipPlan, UserMembership

# -- entitlements ----------------------------------------------------------


def active_memberships(user):
    if not user or not getattr(user, "is_authenticated", False):
        return UserMembership.objects.none()
    return UserMembership.objects.filter(
        user=user, status="active", expires_at__gt=timezone.now()
    ).select_related("plan")


def has_marketplace_membership(user) -> bool:
    return active_memberships(user).filter(plan__covers_marketplace=True).exists()


def has_verification_membership(user) -> bool:
    return active_memberships(user).filter(plan__covers_verification=True).exists()


def has_protection_membership(user) -> bool:
    return active_memberships(user).filter(plan__covers_protection=True).exists()


def priority_subquery(user_ref, *, service):
    """``Exists`` expression: does the user referenced by ``user_ref`` hold an
    active membership covering ``service`` ("verification" | "protection")?
    Used to put members first in the staff review queues (the membership
    "priority" benefit)."""
    from django.db.models import Exists, OuterRef

    return Exists(
        UserMembership.objects.filter(
            user=OuterRef(user_ref), status="active", expires_at__gt=timezone.now(),
            **{f"plan__covers_{service}": True},
        )
    )


# -- checkout lifecycle ------------------------------------------------------


def create_checkout(user, plan: MembershipPlan) -> MembershipCheckout:
    if not plan.is_active:
        raise ValidationError("This membership plan is not currently available.")
    return MembershipCheckout.objects.create(user=user, plan=plan, amount=plan.price)


def _lock_checkout(pk):
    return MembershipCheckout.objects.select_for_update().select_related("plan", "user").get(pk=pk)


def activate_membership(checkout: MembershipCheckout):
    """Create or extend the user's UserMembership for this plan.

    Extends from the later of "now" or the current active expiry, so a
    renewal purchased before expiry doesn't lose the remaining time.
    """
    now = timezone.now()
    existing = (
        UserMembership.objects.select_for_update()
        .filter(user=checkout.user, plan=checkout.plan, status="active", expires_at__gt=now)
        .order_by("-expires_at")
        .first()
    )
    base = existing.expires_at if existing else now
    new_expiry = base + timedelta(days=30 * checkout.plan.duration_months)

    if existing:
        existing.expires_at = new_expiry
        existing.save(update_fields=["expires_at", "updated_at"])
        membership = existing
    else:
        membership = UserMembership.objects.create(
            user=checkout.user, plan=checkout.plan, status="active",
            started_at=now, expires_at=new_expiry,
        )
    checkout.membership = membership
    checkout.save(update_fields=["membership", "updated_at"])
    return membership


def revoke_membership_period(checkout: MembershipCheckout):
    """Undo what ``activate_membership`` granted for a refunded checkout:
    remove this purchase's period from the membership it extended, and end
    the membership if nothing paid-for remains."""
    membership = checkout.membership or (
        UserMembership.objects.filter(user=checkout.user, plan=checkout.plan, status="active")
        .order_by("-expires_at").first()
    )
    if membership is None:
        return None
    membership = UserMembership.objects.select_for_update().get(pk=membership.pk)
    now = timezone.now()
    membership.expires_at = membership.expires_at - timedelta(days=30 * checkout.plan.duration_months)
    if membership.expires_at <= now:
        membership.expires_at = now
        membership.status = "cancelled"
    membership.save(update_fields=["expires_at", "status", "updated_at"])
    return membership


def sandbox_pay(checkout: MembershipCheckout, *, request=None, simulate="success") -> MembershipCheckout:
    """Single-call sandbox/test payment (mock provider only)."""
    from payments import services as payment_services

    return payment_services.sandbox_pay(checkout, request=request, simulate=simulate)


def cancel_checkout(checkout: MembershipCheckout, *, request=None) -> MembershipCheckout:
    with transaction.atomic():
        checkout = _lock_checkout(checkout.pk)
        if checkout.status in ("paid", "cancelled"):
            return checkout
        checkout.status = "cancelled"
        checkout.save(update_fields=["status", "updated_at"])
        checkout.transactions.filter(
            status__in=["created", "pending", "authorized"]
        ).update(status="cancelled")
    log_security_event(
        "membership_checkout_cancelled", request=request, user=checkout.user,
        checkout_id=checkout.checkout_id,
    )
    return checkout


# -- abandoned-checkout reminders --------------------------------------------
#
# Pure functions invoked by the `send_membership_reminders` management
# command (schedule it with cron / Windows Task Scheduler in production) and,
# in development, by the optional in-process scheduler in memberships/apps.py
# (MEMBERSHIP_REMINDER_SCHEDULER).

FIRST_REMINDER_DELAY = timedelta(minutes=30)
SECOND_REMINDER_DELAY = timedelta(hours=24)
CHECKOUT_STALE_AFTER = timedelta(days=7)


def run_reminder_sweep(*, now=None):
    """Create due reminder notifications and expire stale checkouts.

    Returns a summary dict; idempotent per checkout (the reminder_stage
    field prevents ever sending the same stage twice).
    """
    from dashboard.models import Notification

    now = now or timezone.now()
    reminders_sent = 0
    expired = 0

    open_checkouts = MembershipCheckout.objects.filter(
        status__in=MembershipCheckout.OPEN_STATUSES, dismissed_at__isnull=True
    ).select_related("plan", "user")

    for checkout in open_checkouts:
        # Conditional UPDATEs on the status/stage read above: if a payment
        # (or another sweep in a second process) changed the row meanwhile,
        # the update matches nothing and this stale copy is skipped - it can
        # never overwrite "paid" or send the same reminder twice.
        still_open = MembershipCheckout.objects.filter(
            pk=checkout.pk, status__in=MembershipCheckout.OPEN_STATUSES,
            dismissed_at__isnull=True, reminder_stage=checkout.reminder_stage,
        )
        if now - checkout.created_at >= CHECKOUT_STALE_AFTER:
            if still_open.update(status="expired", updated_at=now):
                expired += 1
            continue

        due, stage, title, message = _reminder_due(checkout, now)
        if not due:
            continue

        if not still_open.update(reminder_stage=stage, last_reminder_at=now, updated_at=now):
            continue
        Notification.objects.create(
            user=checkout.user, title=title, message=message, notification_type="membership",
        )
        # Same reminder by e-mail; never raises (see emails.service).
        from emails import events as email_events

        email_events.send_membership_reminder(checkout, title=title, message=message)
        reminders_sent += 1

    return {"reminders_sent": reminders_sent, "expired": expired}


def _reminder_due(checkout: MembershipCheckout, now):
    plan_name = checkout.plan.name
    if checkout.reminder_stage == "none" and now - checkout.created_at >= FIRST_REMINDER_DELAY:
        return (
            True, "first_sent", "Your membership setup is incomplete",
            f'You selected the "{plan_name}" membership but did not complete the '
            "purchase. Would you like to continue?",
        )
    if (
        checkout.reminder_stage == "first_sent"
        and checkout.last_reminder_at
        and now - checkout.last_reminder_at >= SECOND_REMINDER_DELAY
    ):
        return (
            True, "second_sent", "Your selected membership is still waiting for payment",
            f'Need help completing your "{plan_name}" membership purchase? '
            "Continue whenever you're ready.",
        )
    return False, checkout.reminder_stage, "", ""
