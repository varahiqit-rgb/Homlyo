"""
Refunds - full refunds of captured payments through the provider that
captured them, for both Property Protection orders and membership checkouts.

    refund_payable(target, *, requested_by, reason="", amount=None,
                   idempotency_key=None, request=None) -> PaymentRefund
    reconcile_refund_webhook(parsed, event_type) -> str   (called by webhooks)

Rules
-----
* Staff only (enforced by the API view / Django admin that call this).
* FULL refunds only. ``amount`` may be passed for an explicit confirmation
  but must equal the captured amount; partial refunds are rejected (do them
  in the gateway dashboard).
* At most one non-failed refund per captured payment (DB constraint), so
  double clicks / two operators / replays cannot refund twice. A request
  repeated with the same ``idempotency_key`` returns the original refund.
* The refund row is committed BEFORE the gateway is called ("requested"),
  so even a crash mid-call leaves an auditable record and blocks a second
  attempt until an operator marks it failed.
* When the gateway accepts the refund the purchase is revoked immediately
  (order cancelled / membership period removed). The gateway's
  ``refund.processed`` / ``refund.failed`` webhooks then finalise the row;
  a failure flags the payable ``refund_failed`` so it can be retried.
"""

from __future__ import annotations

import logging
import uuid
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from accounts.security import log_security_event
from emails import events as email_events

from .factory import ensure_payments_enabled, get_provider
from .models import PaymentRefund, PaymentTransaction
from .providers.base import PaymentProviderError

logger = logging.getLogger("homlyo")

REFUNDABLE = {"security_order": {"paid", "refund_failed"}, "membership": {"paid", "refund_failed"}}


class RefundConflict(ValidationError):
    status_code = 409
    default_code = "refund_conflict"


# ----------------------------------------------------------------------
# helpers
# ----------------------------------------------------------------------

def _kind(target):
    from memberships.models import MembershipCheckout

    return "membership" if isinstance(target, MembershipCheckout) else "security_order"


def _lock(target):
    return type(target).objects.select_for_update().select_related("plan", "user").get(pk=target.pk)


def _refund_state(target, kind):
    return target.status if kind == "membership" else target.payment_status


def _reference(target, kind):
    return target.checkout_id if kind == "membership" else target.order_id


def _capture_for(target, kind):
    field = "membership_checkout" if kind == "membership" else "order"
    return (
        PaymentTransaction.objects.select_for_update()
        .filter(**{field: target}, status="captured").first()
    )


def _notify(user, title, message):
    try:
        from dashboard.models import Notification

        Notification.objects.create(user=user, title=title, message=message,
                                    notification_type="payment")
    except Exception:  # pragma: no cover
        logger.exception("refund notification failed")


def _revoke(target, kind):
    """Take back what the payment granted (inside the caller's transaction)."""
    if kind == "membership":
        from memberships.services import revoke_membership_period

        target.status = "refunded"
        target.save(update_fields=["status", "updated_at"])
        revoke_membership_period(target)
    else:
        target.payment_status = "refunded"
        target.status = "cancelled"
        target.save(update_fields=["payment_status", "status", "updated_at"])


def _mark_refund_failed_on_payable(target, kind):
    if kind == "membership":
        target.status = "refund_failed"
        target.save(update_fields=["status", "updated_at"])
    else:
        target.payment_status = "refund_failed"
        target.save(update_fields=["payment_status", "updated_at"])


# ----------------------------------------------------------------------
# refund
# ----------------------------------------------------------------------

def refund_payable(target, *, requested_by=None, reason="", amount=None,
                   idempotency_key=None, request=None):
    # Payments off: no refund can be requested or sent to a gateway (503).
    ensure_payments_enabled()
    kind = _kind(target)
    key = (idempotency_key or "").strip()[:100] or f"auto:{uuid.uuid4().hex}"
    key = f"refund:{key}"

    existing = PaymentRefund.objects.filter(idempotency_key=key).select_related("transaction").first()
    if existing is not None:
        same_target = (
            existing.transaction.membership_checkout_id == target.pk if kind == "membership"
            else existing.transaction.order_id == target.pk
        )
        if not same_target:
            raise RefundConflict("This idempotency key was already used for another payment.")
        return existing  # replay of the same request

    provider = get_provider()

    # -- 1. validate + record the request (committed before the gateway call)
    with transaction.atomic():
        target = _lock(target)
        state = _refund_state(target, kind)
        if state == "refunded":
            raise RefundConflict("This payment has already been refunded.")
        if state not in REFUNDABLE[kind]:
            raise ValidationError("Only a paid order or membership can be refunded.")

        capture = _capture_for(target, kind)
        if capture is None or not capture.provider_payment_id:
            raise ValidationError("No captured payment was found to refund.")

        full = Decimal(str(capture.amount)).quantize(Decimal("0.01"))
        if amount not in (None, ""):
            try:
                asked = Decimal(str(amount)).quantize(Decimal("0.01"))
            except Exception:
                raise ValidationError({"amount": "Enter a valid amount."})
            if asked != full:
                raise ValidationError({"amount": (
                    f"Partial refunds are not supported. The refund must be the full "
                    f"captured amount ({full}); issue partial refunds from the gateway dashboard."
                )})

        if provider.name != capture.provider:
            raise ValidationError(
                f"This payment was captured by '{capture.provider}' but the active provider "
                f"is '{provider.name}'. Refund it from that gateway's dashboard."
            )

        try:
            with transaction.atomic():
                refund = PaymentRefund.objects.create(
                    transaction=capture, user=target.user, requested_by=requested_by,
                    provider=capture.provider, amount=full, currency=capture.currency,
                    reason=(reason or "")[:255], status="requested", idempotency_key=key,
                )
        except IntegrityError:
            raise RefundConflict("A refund for this payment already exists or is in progress.")

    # -- 2. call the gateway (outside any DB transaction / row lock)
    try:
        result = provider.refund(provider_payment_id=capture.provider_payment_id, amount=full)
    except PaymentProviderError as exc:
        logger.exception("gateway refund failed for %s", _reference(target, kind))
        PaymentRefund.objects.filter(pk=refund.pk).update(
            status="failed", error_reason=str(exc)[:255], updated_at=timezone.now(),
        )
        log_security_event("payment_refund_failed", request=request, user=requested_by,
                           outcome="fail", reference=_reference(target, kind))
        raise ValidationError("The payment gateway rejected the refund. Nothing was refunded.")

    # -- 3. record the result + revoke the purchase
    from .services import _safe_raw

    status = "processed" if result.status == "processed" else "pending"
    try:
        with transaction.atomic():
            target = _lock(target)
            refund = PaymentRefund.objects.select_for_update().get(pk=refund.pk)
            refund.provider_refund_id = result.provider_refund_id or ""
            refund.status = status
            refund.raw_response = _safe_raw(result.raw or {})
            if status == "processed":
                refund.processed_at = timezone.now()
            refund.save(update_fields=[
                "provider_refund_id", "status", "raw_response", "processed_at", "updated_at",
            ])
            _revoke(target, kind)
    except Exception:
        logger.critical(
            "REFUND EXECUTED BUT NOT RECORDED ref=%s refund_id=%s amount=%s",
            _reference(target, kind), result.provider_refund_id, full,
        )
        raise

    log_security_event("payment_refunded", request=request, user=requested_by,
                       reference=_reference(target, kind), kind=kind, refund_status=status)
    _after_refund_emails(target, kind, full, processed=(status == "processed"), initiated=True)
    return refund


def _after_refund_emails(target, kind, amount, *, processed, initiated):
    reference = _reference(target, kind)
    if kind == "security_order":
        if initiated:
            email_events.send_refund_initiated(target, amount=amount)
        if processed:
            email_events.send_refund_completed(target, amount=amount)
    else:
        if initiated:
            email_events.send_membership_refund(target, amount=amount, completed=processed)
        elif processed:
            email_events.send_membership_refund(target, amount=amount, completed=True)
    if initiated:
        _notify(target.user, "Refund initiated",
                f"A refund of {amount} for {reference} has been initiated.")
    elif processed:
        _notify(target.user, "Refund completed",
                f"The refund of {amount} for {reference} has been completed.")


# ----------------------------------------------------------------------
# webhook reconciliation  (refund.processed / refund.failed)
# ----------------------------------------------------------------------

REFUND_EVENTS = {"refund.processed", "refund.failed", "refund_processed", "refund_failed"}


def reconcile_refund_webhook(parsed, event_type):
    refund_id = parsed.get("provider_refund_id")
    if not refund_id:
        return "refund_without_id"
    # Lock only the refund row: PostgreSQL refuses FOR UPDATE on the
    # nullable side of the outer joins to order / membership_checkout.
    refund = (
        PaymentRefund.objects.select_for_update(of=("self",))
        .select_related("transaction__order", "transaction__membership_checkout")
        .filter(provider_refund_id=refund_id).first()
    )
    if refund is None:
        logger.warning("refund webhook for unknown refund id %s", refund_id)
        return "unknown_refund"

    txn = refund.transaction
    target = txn.membership_checkout or txn.order
    kind = "membership" if txn.membership_checkout_id else "security_order"

    if event_type in ("refund.processed", "refund_processed"):
        if refund.status == "processed":
            return "refund_already_processed"
        refund.status = "processed"
        refund.processed_at = timezone.now()
        refund.save(update_fields=["status", "processed_at", "updated_at"])
        transaction.on_commit(
            lambda: _after_refund_emails(target, kind, refund.amount, processed=True, initiated=False)
        )
        return "refund_processed"

    # refund.failed: the money did not go back. The purchase stays revoked
    # (it was cancelled when the refund was accepted) and is flagged so an
    # operator can retry; never silently re-activated.
    if refund.status == "failed":
        return "refund_already_failed"
    refund.status = "failed"
    refund.error_reason = "gateway reported refund.failed"
    refund.save(update_fields=["status", "error_reason", "updated_at"])
    target = _lock(target)
    _mark_refund_failed_on_payable(target, kind)
    logger.critical("REFUND FAILED at gateway ref=%s refund_id=%s - retry from the admin",
                    _reference(target, kind), refund_id)
    return "refund_failed"
