"""
Mock payment provider - TEST / SANDBOX only.

It reproduces the *shape* of a real gateway integration so that all the
security-relevant code paths are exercised for real:

* an order is created server-side with a server-generated id;
* the browser must return a ``provider_payment_id`` + ``signature``;
* the signature is an HMAC-SHA256 over ``order_id|payment_id`` keyed with
  ``PAYMENT_MOCK_SECRET`` - which lives only on the server, so the client
  cannot forge a "successful" payment;
* the captured amount is taken from the gateway response and re-checked
  by the service layer against the order amount.

To simulate a failed payment, send any signature that is not the valid
HMAC (e.g. ``"invalid"``).
"""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
from decimal import Decimal

from .base import (
    PaymentProvider,
    ProviderOrder,
    RefundResult,
    VerificationResult,
    WebhookVerificationError,
)


class MockPaymentProvider(PaymentProvider):
    name = "mock"

    @property
    def _secret(self) -> bytes:
        return (self.config.get("MOCK_SECRET") or "").encode("utf-8")

    def _sign(self, message: str) -> str:
        return hmac.new(self._secret, message.encode("utf-8"), hashlib.sha256).hexdigest()

    # ------------------------------------------------------------------
    def create_order(self, *, amount, currency, receipt, notes=None):
        provider_order_id = "mock_order_" + secrets.token_hex(10)
        return ProviderOrder(
            provider_order_id=provider_order_id,
            amount=Decimal(str(amount)),
            currency=currency,
            client_config={
                "key_id": "mock_test_key",
                "mode": "test",
                # Convenience for the sandbox UI: a payment id + a VALID
                # signature the demo checkout can echo back to /verify.
                # (A real gateway returns these from its checkout widget.)
                "mock_payment_id": "mock_pay_" + secrets.token_hex(10),
            },
            raw={"receipt": receipt, "notes": notes or {}},
        )

    def _valid_signature_for(self, provider_order_id, provider_payment_id):
        return self._sign(f"{provider_order_id}|{provider_payment_id}")

    def verify_payment(self, *, provider_order_id, provider_payment_id, signature):
        expected = self._valid_signature_for(provider_order_id, provider_payment_id)
        if not signature or not hmac.compare_digest(str(signature), expected):
            return VerificationResult(
                verified=False,
                provider_payment_id=provider_payment_id,
                status="failed",
                reason="signature_mismatch",
            )
        return VerificationResult(
            verified=True,
            provider_payment_id=provider_payment_id,
            status="captured",
            amount=None,  # mock cannot independently know the amount
            currency=self.currency,
            raw={"provider_order_id": provider_order_id},
        )

    def verify_webhook(self, *, body: bytes, headers: dict):
        provided = headers.get("X-HOMLYO-Signature") or headers.get("HTTP_X_HOMLYO_SIGNATURE")
        expected = hmac.new(self._secret, body, hashlib.sha256).hexdigest()
        if not provided or not hmac.compare_digest(str(provided), expected):
            raise WebhookVerificationError("invalid webhook signature")
        try:
            return json.loads(body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise WebhookVerificationError("invalid webhook body") from exc

    def parse_webhook(self, event):
        parsed = super().parse_webhook(event)
        if event.get("amount") not in (None, ""):
            parsed["amount"] = Decimal(str(event["amount"]))
        return parsed

    def refund(self, *, provider_payment_id, amount):
        return RefundResult(
            provider_refund_id="mock_rfnd_" + secrets.token_hex(8),
            status="processed",
            amount=Decimal(str(amount)),
            raw={"payment_id": provider_payment_id},
        )

    def public_config(self):
        return {"key_id": "mock_test_key", "provider": "mock", "mode": "test"}

    # Helper used by the legacy single-call sandbox endpoint.
    def sandbox_signature(self, provider_order_id, provider_payment_id):
        return self._valid_signature_for(provider_order_id, provider_payment_id)
