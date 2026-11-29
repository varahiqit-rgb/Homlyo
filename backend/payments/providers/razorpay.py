"""
Razorpay provider - inactive until real credentials are supplied.

Enable by setting in the environment (see backend/.env.example):

    PAYMENT_PROVIDER=razorpay
    PAYMENT_MODE=test                 # "live" only with rzp_live_ keys
    RAZORPAY_KEY_ID=rzp_test_...
    RAZORPAY_KEY_SECRET=...
    RAZORPAY_WEBHOOK_SECRET=...       # from Dashboard -> Webhooks

No SDK is required: this module talks to the documented Razorpay REST API
(https://api.razorpay.com/v1) with the standard library, and verifies
checkout / webhook signatures with HMAC-SHA256 exactly as Razorpay
specifies. Every network call goes through :meth:`RazorpayProvider._request`
so tests can stub it - no test ever contacts Razorpay.

Test vs live separation: ``PAYMENT_MODE=live`` refuses ``rzp_test_`` keys
and ``PAYMENT_MODE=test`` refuses ``rzp_live_`` keys, so a misconfigured
environment fails loudly at start-up instead of charging real cards (or
silently not charging them).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import urllib.error
import urllib.request
from decimal import Decimal

from django.core.exceptions import ImproperlyConfigured

from .base import (
    PaymentProvider,
    PaymentProviderError,
    ProviderOrder,
    RefundResult,
    VerificationResult,
    WebhookVerificationError,
)

API_BASE = "https://api.razorpay.com/v1"
TIMEOUT_SECONDS = 20


def to_paise(amount) -> int:
    return int((Decimal(str(amount)) * 100).to_integral_value())


def from_paise(value) -> Decimal | None:
    if value in (None, ""):
        return None
    return (Decimal(str(value)) / 100).quantize(Decimal("0.01"))


class RazorpayProvider(PaymentProvider):
    name = "razorpay"

    def __init__(self, config):
        super().__init__(config)
        self.key_id = (config.get("RAZORPAY_KEY_ID") or "").strip()
        self._key_secret = (config.get("RAZORPAY_KEY_SECRET") or "").strip()
        self._webhook_secret = (config.get("RAZORPAY_WEBHOOK_SECRET") or "").strip()

        if not (self.key_id and self._key_secret):
            raise ImproperlyConfigured(
                "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set to use the "
                "razorpay payment provider."
            )
        if self.mode == "live" and self.key_id.startswith("rzp_test_"):
            raise ImproperlyConfigured("PAYMENT_MODE=live cannot be used with a rzp_test_ key.")
        if self.mode != "live" and self.key_id.startswith("rzp_live_"):
            raise ImproperlyConfigured(
                "A rzp_live_ key requires PAYMENT_MODE=live (refusing to mix test and live)."
            )

    # ------------------------------------------------------------------
    # HTTP
    # ------------------------------------------------------------------
    def _request(self, method: str, path: str, payload: dict | None = None) -> dict:
        """Authenticated JSON call to the Razorpay API.

        Raises :class:`PaymentProviderError` with a safe, generic message on
        any failure - the gateway's response body is never echoed to clients.
        """
        url = f"{API_BASE}{path}"
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        token = base64.b64encode(f"{self.key_id}:{self._key_secret}".encode()).decode()
        req = urllib.request.Request(
            url,
            data=data,
            method=method,
            headers={
                "Authorization": f"Basic {token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
                return json.loads(resp.read().decode("utf-8") or "{}")
        except urllib.error.HTTPError as exc:
            raise PaymentProviderError(
                f"Razorpay API returned HTTP {exc.code} for {method} {path}"
            ) from exc
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            raise PaymentProviderError(
                f"Razorpay API unreachable for {method} {path}"
            ) from exc

    # ------------------------------------------------------------------
    # signatures
    # ------------------------------------------------------------------
    @staticmethod
    def _hmac(secret: str, message: bytes) -> str:
        return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()

    def checkout_signature(self, provider_order_id: str, provider_payment_id: str) -> str:
        return self._hmac(self._key_secret, f"{provider_order_id}|{provider_payment_id}".encode())

    # ------------------------------------------------------------------
    # PaymentProvider API
    # ------------------------------------------------------------------
    def create_order(self, *, amount, currency, receipt, notes=None):
        order = self._request("POST", "/orders", {
            "amount": to_paise(amount),
            "currency": currency,
            "receipt": str(receipt)[:40],
            "notes": {k: str(v)[:256] for k, v in (notes or {}).items()},
        })
        if not order.get("id"):
            raise PaymentProviderError("Razorpay did not return an order id")
        return ProviderOrder(
            provider_order_id=order["id"],
            amount=Decimal(str(amount)),
            currency=currency,
            client_config={"key_id": self.key_id, "mode": self.mode},
            raw=order,
        )

    def verify_payment(self, *, provider_order_id, provider_payment_id, signature):
        expected = self.checkout_signature(provider_order_id, provider_payment_id)
        if not signature or not hmac.compare_digest(str(signature), expected):
            return VerificationResult(
                verified=False,
                provider_payment_id=provider_payment_id,
                reason="signature_mismatch",
            )

        # Signature proves the browser did not forge the ids; the gateway is
        # still asked for the authoritative status + amount.
        payment = self._request("GET", f"/payments/{provider_payment_id}")
        if payment.get("order_id") and payment["order_id"] != provider_order_id:
            return VerificationResult(
                verified=False, provider_payment_id=provider_payment_id,
                reason="order_mismatch", raw=payment,
            )

        if payment.get("status") == "authorized":
            # Account not set to auto-capture: capture explicitly.
            payment = self._request("POST", f"/payments/{provider_payment_id}/capture", {
                "amount": payment.get("amount"),
                "currency": payment.get("currency"),
            })

        captured = payment.get("status") == "captured"
        return VerificationResult(
            verified=captured,
            provider_payment_id=provider_payment_id,
            status=payment.get("status", "failed"),
            amount=from_paise(payment.get("amount")),
            currency=payment.get("currency", ""),
            reason="" if captured else f"payment status={payment.get('status')}",
            raw=payment,
        )

    def verify_webhook(self, *, body: bytes, headers: dict):
        signature = headers.get("X-Razorpay-Signature")
        if not signature or not self._webhook_secret:
            raise WebhookVerificationError("missing webhook signature/secret")
        expected = self._hmac(self._webhook_secret, body)
        if not hmac.compare_digest(str(signature), expected):
            raise WebhookVerificationError("invalid webhook signature")
        try:
            event = json.loads(body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise WebhookVerificationError("invalid webhook body") from exc
        # Razorpay sends the unique event id as a header, not in the body.
        if headers.get("X-Razorpay-Event-Id"):
            event.setdefault("id", headers["X-Razorpay-Event-Id"])
        return event

    def parse_webhook(self, event: dict) -> dict:
        payload = event.get("payload") or {}
        payment = (payload.get("payment") or {}).get("entity") or {}
        refund = (payload.get("refund") or {}).get("entity") or {}
        return {
            "event_type": event.get("event", ""),
            "provider_order_id": payment.get("order_id", ""),
            "provider_payment_id": payment.get("id", ""),
            "amount": from_paise(payment.get("amount")),
            "status": payment.get("status", ""),
            "reference": "",
            "provider_refund_id": refund.get("id", ""),
        }

    def refund(self, *, provider_payment_id, amount):
        refund = self._request("POST", f"/payments/{provider_payment_id}/refund", {
            "amount": to_paise(amount),
        })
        return RefundResult(
            provider_refund_id=refund.get("id", ""),
            status=refund.get("status", "pending"),
            amount=from_paise(refund.get("amount")),
            raw=refund,
        )

    def public_config(self):
        return {"key_id": self.key_id, "provider": "razorpay", "mode": self.mode}
