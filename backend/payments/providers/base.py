"""Provider-agnostic payment interface.

Concrete providers (mock, razorpay, ...) implement :class:`PaymentProvider`.
Switching providers is an environment-variable change only - no calling
code depends on a specific gateway.
"""

from __future__ import annotations

import abc
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any


@dataclass
class ProviderOrder:
    """Result of creating an order/intent with the gateway."""

    provider_order_id: str
    amount: Decimal
    currency: str
    # Extra data safe to expose to the browser (e.g. public key id).
    client_config: dict[str, Any] = field(default_factory=dict)
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class VerificationResult:
    verified: bool
    provider_payment_id: str = ""
    status: str = "failed"          # captured | authorized | failed
    amount: Decimal | None = None   # amount the gateway confirms, in major units
    currency: str = ""
    reason: str = ""
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass
class RefundResult:
    provider_refund_id: str
    status: str = "pending"          # pending | processed | failed
    amount: Decimal | None = None
    raw: dict[str, Any] = field(default_factory=dict)


class PaymentProvider(abc.ABC):
    name: str = "base"

    def __init__(self, config: dict):
        self.config = config
        self.mode = (config.get("MODE") or "test").lower()
        self.currency = config.get("CURRENCY", "INR")

    # -- order creation -------------------------------------------------
    @abc.abstractmethod
    def create_order(self, *, amount: Decimal, currency: str, receipt: str,
                     notes: dict | None = None) -> ProviderOrder:
        ...

    # -- server-side verification ------------------------------------------------
    @abc.abstractmethod
    def verify_payment(self, *, provider_order_id: str, provider_payment_id: str,
                       signature: str) -> VerificationResult:
        ...

    # -- webhook verification ----------------------------------------------------
    @abc.abstractmethod
    def verify_webhook(self, *, body: bytes, headers: dict) -> dict:
        """Return the parsed, signature-verified event payload.

        Must raise :class:`WebhookVerificationError` if the signature is
        missing or invalid.
        """
        ...

    def parse_webhook(self, event: dict) -> dict:
        """Normalise a verified webhook into
        ``{event_type, provider_order_id, provider_payment_id, amount, status,
        reference}`` where ``reference`` is a HOMLYO order/checkout id when the
        provider sends one (mock only)."""
        return {
            "event_type": str(event.get("event") or event.get("type") or ""),
            "provider_order_id": str(event.get("provider_order_id") or ""),
            "provider_payment_id": str(event.get("payment_id") or ""),
            "amount": None,
            "status": "",
            "reference": str(event.get("order_id") or ""),
            "provider_refund_id": str(event.get("refund_id") or ""),
        }

    # -- refunds -----------------------------------------------------------------
    def refund(self, *, provider_payment_id: str, amount: Decimal) -> RefundResult:
        raise PaymentProviderError(f"Refunds are not supported by provider {self.name!r}.")

    # -- browser-safe configuration --------------------------------------------
    def public_config(self) -> dict:
        """Only non-secret values (e.g. publishable key id)."""
        return {}


class WebhookVerificationError(Exception):
    pass


class PaymentProviderError(Exception):
    """The gateway could not be reached or rejected a server-side call.

    The message is for server logs only; views return a generic error."""
