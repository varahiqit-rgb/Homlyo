"""Payment provider used when payments are switched off.

Selected with ``PAYMENT_PROVIDER=disabled`` (``PAYMENT_MODE`` then reports
``disabled``). It needs no credentials, contacts no gateway and can never
create, verify, capture or refund a payment, or accept a webhook: every
operation raises :class:`payments.exceptions.PaymentsUnavailable` (HTTP 503).

The service layer already refuses payment operations up front
(``payments.factory.ensure_payments_enabled``); this class is the second
line of defence, so a code path that reaches the provider directly still
cannot move money or settle a transaction.
"""

from __future__ import annotations

from ..exceptions import PaymentsUnavailable
from .base import PaymentProvider


class DisabledPaymentProvider(PaymentProvider):
    name = "disabled"

    def __init__(self, config: dict):
        super().__init__(config)
        self.mode = "disabled"

    def create_order(self, *, amount, currency, receipt, notes=None):
        raise PaymentsUnavailable()

    def verify_payment(self, *, provider_order_id, provider_payment_id, signature):
        raise PaymentsUnavailable()

    def verify_webhook(self, *, body, headers):
        raise PaymentsUnavailable()

    def parse_webhook(self, event):
        raise PaymentsUnavailable()

    def refund(self, *, provider_payment_id, amount):
        raise PaymentsUnavailable()

    def sandbox_signature(self, provider_order_id, provider_payment_id):
        raise PaymentsUnavailable()

    def public_config(self) -> dict:
        return {"enabled": False}
