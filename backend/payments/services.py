"""
Payment orchestration - the backend is the sole authority on payment
outcome.

Two kinds of things can be paid for, through ONE pipeline:

* ``security.SecurityOrder``         (Property Protection plan)
* ``memberships.MembershipCheckout`` (membership plan)

Each is wrapped in a small "payable" adapter (``_SecurityOrderPayable`` /
``_MembershipPayable``) that knows how to lock, inspect, activate and notify
for its model. Everything else - provider calls, PaymentTransaction rows,
signature + amount verification, idempotency, webhooks - is shared.

Public API (``target`` is a SecurityOrder or a MembershipCheckout):

    initiate_payment(target, request=None)      -> dict for the browser
    verify_and_capture(target, *, provider_payment_id, signature, request=None)
    sandbox_pay(target, request=None, simulate="success")   (mock provider only)
    cancel_payment(order, request=None)          (security orders)
    refund_payment(target, ...)                  (full refund - see payments/refunds.py)
    handle_webhook(request)                      -> dict

With PAYMENT_PROVIDER=disabled every operation above except cancel_payment
raises ``payments.exceptions.PaymentsUnavailable`` (HTTP 503) before any
database write or provider call.
"""

from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError

from accounts.security import log_security_event
from emails import events as email_events

from .factory import ensure_payments_enabled, get_provider, provider_is_mock
from .models import PaymentTransaction, WebhookEvent
from .providers.base import PaymentProviderError, WebhookVerificationError

logger = logging.getLogger("homlyo")


class PaymentGatewayUnavailable(APIException):
    status_code = 502
    default_detail = "The payment gateway is unavailable. Please try again shortly."
    default_code = "payment_gateway_unavailable"


# ----------------------------------------------------------------------
# helpers
# ----------------------------------------------------------------------

def _digest(value: str) -> str:
    return hashlib.sha256((value or "").encode("utf-8")).hexdigest()


def _currency() -> str:
    return settings.PAYMENTS.get("CURRENCY", "INR")


def _mode() -> str:
    return settings.PAYMENTS.get("MODE", "test")


def _notify(user, notification_type, title, message):
    """Best-effort in-app notification; never breaks the payment flow."""
    try:
        from dashboard.models import Notification

        Notification.objects.create(
            user=user, title=title, message=message, notification_type=notification_type,
        )
    except Exception:  # pragma: no cover - defensive
        logger.exception("failed to create payment notification")


def _amounts_match(expected, got) -> bool:
    q = Decimal("0.01")
    return Decimal(str(expected)).quantize(q) == Decimal(str(got)).quantize(q)


# ----------------------------------------------------------------------
# payable adapters
# ----------------------------------------------------------------------

class _SecurityOrderPayable:
    kind = "security_order"
    txn_field = "order"
    PAYABLE = {"pending", "payment_pending", "failed"}

    def __init__(self, obj):
        self.obj = obj

    @staticmethod
    def lock(pk):
        from security.models import SecurityOrder

        return SecurityOrder.objects.select_for_update().select_related("plan", "user").get(pk=pk)

    @property
    def reference(self):
        return self.obj.order_id

    def is_paid(self):
        return self.obj.payment_status == "paid"

    def can_pay(self):
        return self.obj.status in self.PAYABLE or self.obj.status == "active"

    def mark_pending(self):
        if self.obj.status in self.PAYABLE:
            self.obj.status = "payment_pending"
            self.obj.save(update_fields=["status", "updated_at"])

    def mark_failed(self):
        self.obj.payment_status = "failed"
        self.obj.save(update_fields=["payment_status", "updated_at"])

    def activate(self, provider_payment_id):
        order = self.obj
        months = getattr(order.plan, "duration_months", 1) or 1
        today = timezone.localdate()
        order.payment_status = "paid"
        order.status = "active"
        order.payment_id = provider_payment_id
        order.start_date = today
        order.end_date = today + timedelta(days=30 * months)
        order.paid_at = timezone.now()
        order.save(update_fields=[
            "payment_status", "status", "payment_id", "start_date", "end_date",
            "paid_at", "updated_at",
        ])

    # -- side effects ----------------------------------------------------
    def on_initiated(self, provider_name):
        email_events.send_payment_initiated(self.obj, provider=provider_name)
        _notify(self.obj.user, "payment", "Payment started",
                f"Payment for order {self.obj.order_id} has been initiated.")

    def on_captured(self, reference):
        order = self.obj
        paid_at = timezone.now().strftime("%Y-%m-%d %H:%M UTC")
        email_events.send_payment_success(order, payment_reference=reference, paid_at=paid_at)
        _notify(order.user, "payment", "Payment successful",
                f"Payment for order {order.order_id} was successful. Plan is now active.")

    def on_failed(self):
        email_events.send_payment_failed(self.obj, reason="Payment could not be verified.")
        _notify(self.obj.user, "payment", "Payment failed",
                f"Payment verification failed for order {self.obj.order_id}.")


class _MembershipPayable:
    kind = "membership"
    txn_field = "membership_checkout"
    PAYABLE = {"created", "payment_pending", "payment_failed"}

    def __init__(self, obj):
        self.obj = obj

    @staticmethod
    def lock(pk):
        from memberships.models import MembershipCheckout

        return (
            MembershipCheckout.objects.select_for_update()
            .select_related("plan", "user").get(pk=pk)
        )

    @property
    def reference(self):
        return self.obj.checkout_id

    def is_paid(self):
        return self.obj.status == "paid"

    def can_pay(self):
        return self.obj.status in self.PAYABLE

    def mark_pending(self):
        self.obj.status = "payment_pending"
        self.obj.save(update_fields=["status", "updated_at"])

    def mark_failed(self):
        self.obj.status = "payment_failed"
        self.obj.save(update_fields=["status", "updated_at"])

    def activate(self, provider_payment_id):
        from memberships.services import activate_membership

        checkout = self.obj
        checkout.status = "paid"
        checkout.payment_id = provider_payment_id
        checkout.paid_at = timezone.now()
        checkout.save(update_fields=["status", "payment_id", "paid_at", "updated_at"])
        activate_membership(checkout)

    def on_initiated(self, provider_name):
        pass  # memberships only notify on the outcome

    def on_captured(self, reference):
        email_events.send_membership_activated(self.obj)
        _notify(self.obj.user, "membership", "Membership active",
                f'Your "{self.obj.plan.name}" membership is now active.')

    def on_failed(self):
        email_events.send_membership_payment_failed(
            self.obj, reason="The payment could not be verified."
        )
        _notify(self.obj.user, "membership", "Membership payment failed",
                f"Payment for checkout {self.obj.checkout_id} could not be verified.")


def _payable(target):
    from memberships.models import MembershipCheckout

    if isinstance(target, MembershipCheckout):
        return _MembershipPayable(target)
    return _SecurityOrderPayable(target)


def _locked(payable_cls, pk):
    return payable_cls(payable_cls.lock(pk))


def _txns(payable):
    return PaymentTransaction.objects.filter(**{payable.txn_field: payable.obj})


# ----------------------------------------------------------------------
# initiate
# ----------------------------------------------------------------------

def initiate_payment(target, *, request=None):
    ensure_payments_enabled()
    provider = get_provider()
    cls = type(_payable(target))

    with transaction.atomic():
        p = _locked(cls, target.pk)

        if p.is_paid():
            raise ValidationError("This order has already been paid.")
        if not p.can_pay():
            raise ValidationError("This order cannot be paid in its current state.")

        # Reuse an in-flight transaction (protects against a double-tap on
        # "pay"); a previously *failed* / *cancelled* attempt does NOT block
        # a fresh one, so retry-after-failure works.
        txn = _txns(p).filter(status__in=["created", "pending"]).order_by("-created_at").first()
        created = txn is None
        client_config = {}
        if created:
            try:
                provider_order = provider.create_order(
                    amount=p.obj.amount,
                    currency=_currency(),
                    receipt=p.reference,
                    notes={"reference": p.reference, "kind": p.kind,
                           "user_id": str(p.obj.user_id)},
                )
            except PaymentProviderError:
                logger.exception("provider create_order failed for %s", p.reference)
                raise PaymentGatewayUnavailable()
            txn = PaymentTransaction.objects.create(
                **{p.txn_field: p.obj},
                user=p.obj.user,
                provider=provider.name,
                mode=_mode(),
                provider_order_id=provider_order.provider_order_id,
                amount=p.obj.amount,
                currency=_currency(),
                status="pending",
                idempotency_key=f"initiate:{p.reference}:{uuid.uuid4().hex[:12]}",
                raw_response=_safe_raw(provider_order.raw),
            )
            client_config = dict(provider_order.client_config)

        p.mark_pending()

    if created:
        p.on_initiated(provider.name)

    log_security_event(
        "payment_initiated", request=request, user=p.obj.user,
        reference=p.reference, kind=p.kind, provider=provider.name,
    )

    client_config.update(provider.public_config())
    return {
        "order_id": p.reference,
        "kind": p.kind,
        "provider": provider.name,
        "mode": _mode(),
        "provider_order_id": txn.provider_order_id,
        "amount": str(p.obj.amount),
        "amount_minor": int((Decimal(str(p.obj.amount)) * 100).to_integral_value()),
        "currency": txn.currency,
        # publishable/public values only - never a secret key
        "client_config": client_config,
    }


# ----------------------------------------------------------------------
# verify + capture
# ----------------------------------------------------------------------

def verify_and_capture(target, *, provider_payment_id, signature, request=None):
    """Verify a payment with the provider and, only if valid, capture it.

    A verification FAILURE is committed (failed transaction row + target
    marked failed + failure email) and then surfaced to the caller as a
    ValidationError - the failure state must survive, so the persistence
    happens inside the atomic block and the exception is raised *after* it
    commits.
    """
    ensure_payments_enabled()
    provider = get_provider()
    cls = type(_payable(target))

    outcome = None          # "captured" | "failed" | "amount_mismatch"
    failure_reason = ""

    with transaction.atomic():
        p = _locked(cls, target.pk)

        # ---- idempotency: already settled -------------------------------
        if p.is_paid():
            log_security_event(
                "payment_verify_noop", request=request, user=p.obj.user,
                reference=p.reference, note="already_paid",
            )
            return p.obj

        txn = (
            _txns(p).select_for_update()
            .filter(status__in=["created", "pending", "authorized"])
            .order_by("-created_at")
            .first()
        )
        if txn is None:
            raise ValidationError(
                "No pending payment found for this order. Start the payment again."
            )

        try:
            result = provider.verify_payment(
                provider_order_id=txn.provider_order_id,
                provider_payment_id=provider_payment_id,
                signature=signature,
            )
        except PaymentProviderError:
            # Gateway unreachable: leave the transaction pending so a retry
            # (or the webhook) can still settle it.
            logger.exception("provider verify failed for %s", p.reference)
            raise PaymentGatewayUnavailable()

        verified = bool(result.verified)

        # ---- amount tamper check (only meaningful when verified) --------
        amount_ok = True
        if verified and result.amount is not None:
            amount_ok = _amounts_match(p.obj.amount, result.amount)

        if not verified or not amount_ok:
            outcome = "amount_mismatch" if (verified and not amount_ok) else "failed"
            failure_reason = (
                "amount_mismatch" if outcome == "amount_mismatch"
                else (result.reason or "verification_failed")
            )
            txn.status = "failed"
            txn.provider_payment_id = provider_payment_id or ""
            txn.error_reason = failure_reason[:255]
            txn.raw_response = _safe_raw(result.raw)
            txn.save(update_fields=[
                "status", "provider_payment_id", "error_reason",
                "raw_response", "updated_at",
            ])
            p.mark_failed()
            if outcome == "amount_mismatch":
                logger.critical(
                    "payment amount mismatch ref=%s expected=%s provider=%s",
                    p.reference, p.obj.amount, result.amount,
                )
        else:
            # ---- success -----------------------------------------------
            _capture(txn, payment_id=result.provider_payment_id or provider_payment_id,
                     signature=signature, raw=result.raw)
            p.activate(txn.provider_payment_id)
            outcome = "captured"
            reference = txn.provider_payment_id
            transaction.on_commit(lambda: p.on_captured(reference))

    # ---- after commit --------------------------------------------------
    if outcome == "captured":
        log_security_event(
            "payment_captured", request=request, user=p.obj.user,
            reference=p.reference, kind=p.kind, provider=provider.name,
        )
        return p.obj

    event = "payment_amount_mismatch" if outcome == "amount_mismatch" else "payment_verify_failed"
    log_security_event(
        event, request=request, user=p.obj.user, outcome="fail",
        reference=p.reference, kind=p.kind, reason=failure_reason,
    )
    p.on_failed()
    raise ValidationError("Payment verification failed.")


def _capture(txn, *, payment_id, signature="", raw=None):
    txn.status = "captured"
    txn.provider_payment_id = payment_id or txn.provider_payment_id
    if signature:
        txn.signature_digest = _digest(signature)
    txn.captured_at = timezone.now()
    txn.raw_response = _safe_raw(raw or {})
    txn.save(update_fields=[
        "status", "provider_payment_id", "signature_digest",
        "captured_at", "raw_response", "updated_at",
    ])


# ----------------------------------------------------------------------
# sandbox one-call flow (mock provider only)
# ----------------------------------------------------------------------

def sandbox_pay(target, *, request=None, simulate="success"):
    """Run initiate -> (simulated checkout) -> verify in one call.

    Only available with the mock provider. The signature is generated by
    the server-side mock gateway, so this exercises exactly the same
    verification code as a live payment.
    """
    ensure_payments_enabled()
    if not provider_is_mock():
        raise ValidationError(
            "This endpoint is only available with the sandbox payment provider. "
            "Use the initiate + verify flow."
        )

    p = _payable(target)
    if p.is_paid():
        return target

    initiate_payment(target, request=request)
    target.refresh_from_db()
    p = _payable(target)

    txn = _txns(p).filter(status__in=["created", "pending"]).order_by("-created_at").first()
    if txn is None:  # already paid
        return target

    provider = get_provider()
    payment_id = "mock_pay_" + hashlib.sha1(txn.provider_order_id.encode()).hexdigest()[:16]

    if simulate == "failure":
        signature = "simulated-failure"
    else:
        signature = provider.sandbox_signature(txn.provider_order_id, payment_id)

    return verify_and_capture(
        target, provider_payment_id=payment_id, signature=signature, request=request
    )


# ----------------------------------------------------------------------
# cancel / refund
# ----------------------------------------------------------------------

def cancel_payment(order, *, request=None):
    with transaction.atomic():
        p = _locked(_SecurityOrderPayable, order.pk)
        order = p.obj
        if order.payment_status == "paid":
            raise ValidationError("A paid order cannot be cancelled; request a refund instead.")

        _txns(p).filter(status__in=["created", "pending", "authorized"]).update(status="cancelled")

        order.status = "cancelled"
        order.save(update_fields=["status", "updated_at"])

    log_security_event("payment_cancelled", request=request, user=order.user, order_id=order.order_id)
    email_events.send_payment_cancelled(order)
    _notify(order.user, "order", "Order cancelled", f"Order {order.order_id} was cancelled.")
    return order


def refund_payment(target, *, request=None, requested_by=None, reason="",
                   amount=None, idempotency_key=None):
    """Full refund of a paid security order or membership checkout.

    Thin wrapper kept for existing callers; the implementation (idempotency,
    duplicate prevention, status tracking, webhooks) is in payments.refunds.
    """
    from .refunds import refund_payable

    if requested_by is None and request is not None:
        requested_by = getattr(request, "user", None)
    return refund_payable(
        target, requested_by=requested_by, reason=reason, amount=amount,
        idempotency_key=idempotency_key, request=request,
    )


# ----------------------------------------------------------------------
# webhook
# ----------------------------------------------------------------------

SUCCESS_EVENTS = {"payment.captured", "order.paid", "payment_success"}
FAILURE_EVENTS = {"payment.failed", "payment_failed"}


def handle_webhook(request):
    # Payments off: never verify, record or reconcile a webhook - the event
    # is refused (503) before the body is even parsed.
    ensure_payments_enabled()
    provider = get_provider()
    body = request.body or b""

    try:
        event = provider.verify_webhook(body=body, headers=_header_map(request))
    except WebhookVerificationError as exc:
        log_security_event("payment_webhook_rejected", request=request, outcome="denied",
                           reason=str(exc))
        raise PermissionDenied("Invalid webhook signature.")

    event_id = str(event.get("id") or event.get("event_id") or _digest(body.decode("utf-8", "ignore")))
    parsed = provider.parse_webhook(event)
    event_type = (parsed.get("event_type") or "unknown")[:120]

    with transaction.atomic():
        obj, created = WebhookEvent.objects.select_for_update().get_or_create(
            provider=provider.name,
            event_id=event_id[:190],
            defaults={
                "event_type": event_type,
                "payload_digest": _digest(body.decode("utf-8", "ignore")),
            },
        )
        if not created and obj.processed:
            return {"status": "duplicate_ignored"}

        note = _reconcile_from_webhook(parsed, event_type)

        obj.processed = True
        obj.event_type = event_type
        obj.notes = (note or "")[:255]
        obj.save(update_fields=["processed", "event_type", "notes"])

    log_security_event("payment_webhook_processed", request=request,
                       event_type=event_type, event_id=event_id[:32], note=note)
    return {"status": "processed", "event": event_type}


def _find_webhook_target(parsed):
    """Return ``(payable_cls, target_pk, txn)`` or ``(None, None, None)``."""
    provider_order_id = parsed.get("provider_order_id")
    if provider_order_id:
        txn = (
            PaymentTransaction.objects.filter(provider_order_id=provider_order_id)
            .exclude(status="refunded")
            .order_by("-created_at")
            .first()
        )
        if txn is not None:
            if txn.order_id:
                return _SecurityOrderPayable, txn.order_id, txn
            if txn.membership_checkout_id:
                return _MembershipPayable, txn.membership_checkout_id, txn

    # Mock/sandbox events may reference the HOMLYO id directly.
    reference = parsed.get("reference")
    if reference:
        from memberships.models import MembershipCheckout
        from security.models import SecurityOrder

        order = SecurityOrder.objects.filter(order_id=reference).first()
        if order is not None:
            return _SecurityOrderPayable, order.pk, None
        checkout = MembershipCheckout.objects.filter(checkout_id=reference).first()
        if checkout is not None:
            return _MembershipPayable, checkout.pk, None
    return None, None, None


def _reconcile_from_webhook(parsed, event_type):
    """Idempotently bring an order/checkout in line with a verified webhook.

    Runs inside the caller's transaction. Returns a short note for the
    WebhookEvent audit row.
    """
    from .refunds import REFUND_EVENTS, reconcile_refund_webhook

    if event_type in REFUND_EVENTS:
        return reconcile_refund_webhook(parsed, event_type)
    if event_type not in SUCCESS_EVENTS | FAILURE_EVENTS:
        return "ignored_event_type"

    cls, pk, txn = _find_webhook_target(parsed)
    if cls is None:
        return "no_matching_order"

    p = _locked(cls, pk)
    if txn is not None:
        txn = PaymentTransaction.objects.select_for_update().get(pk=txn.pk)

    if p.is_paid():
        return "already_paid"

    payment_id = parsed.get("provider_payment_id") or "webhook"

    if event_type in FAILURE_EVENTS:
        # A failed ATTEMPT does not end the gateway order: Razorpay keeps the
        # checkout open on the same order id so the customer can retry with
        # another card. Marking the transaction failed here would make that
        # successful retry unverifiable, so failures are recorded only.
        if txn is not None and txn.status in ("created", "pending", "authorized"):
            txn.error_reason = f"webhook: attempt {payment_id} failed"[:255]
            txn.save(update_fields=["error_reason", "updated_at"])
        return "attempt_failed_recorded"

    # A membership checkout the reminder sweep expired was only abandoned
    # from our side - if the customer really paid, honour it.
    late_membership = p.kind == "membership" and p.obj.status == "expired"
    if not (p.can_pay() or late_membership):
        # Cancelled / refunded: never re-activate from a late or replayed
        # success event. Money captured here needs a manual refund.
        logger.critical(
            "success webhook for non-payable %s ref=%s payment=%s - review and refund manually",
            p.kind, p.reference, payment_id,
        )
        return "not_payable"

    amount = parsed.get("amount")
    if amount is not None and not _amounts_match(p.obj.amount, amount):
        logger.critical(
            "webhook amount mismatch ref=%s expected=%s got=%s",
            p.reference, p.obj.amount, amount,
        )
        if txn is not None:
            txn.status = "failed"
            txn.error_reason = "webhook: amount_mismatch"
            txn.save(update_fields=["status", "error_reason", "updated_at"])
        return "amount_mismatch"

    if txn is None:
        txn = PaymentTransaction.objects.create(
            **{p.txn_field: p.obj},
            user=p.obj.user,
            provider=get_provider().name,
            mode=_mode(),
            provider_order_id=parsed.get("provider_order_id") or "",
            amount=p.obj.amount,
            currency=_currency(),
            status="pending",
            idempotency_key=f"webhook:{p.reference}:{uuid.uuid4().hex[:12]}",
        )
    _capture(txn, payment_id=payment_id, raw={"source": "webhook", "event": event_type})
    p.activate(txn.provider_payment_id)
    reference = txn.provider_payment_id
    transaction.on_commit(lambda: p.on_captured(reference))
    return "captured"


# ----------------------------------------------------------------------
# internals
# ----------------------------------------------------------------------

def _header_map(request):
    return {
        "X-HOMLYO-Signature": request.headers.get("X-HOMLYO-Signature"),
        "X-Razorpay-Signature": request.headers.get("X-Razorpay-Signature"),
        "X-Razorpay-Event-Id": request.headers.get("X-Razorpay-Event-Id"),
    }


_SENSITIVE_RAW_KEYS = {"signature", "secret", "key", "token", "authorization", "password"}


def _safe_raw(data):
    """Strip anything that looks sensitive before persisting a provider blob."""
    if not isinstance(data, dict):
        return {}
    clean = {}
    for key, value in data.items():
        if any(marker in key.lower() for marker in _SENSITIVE_RAW_KEYS):
            continue
        if isinstance(value, dict):
            clean[key] = _safe_raw(value)
        elif isinstance(value, (str, int, float, bool)) or value is None:
            clean[key] = value
        else:
            clean[key] = str(value)[:200]
    return clean
