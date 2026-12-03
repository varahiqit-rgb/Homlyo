"""Return the configured payment provider instance."""

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from .exceptions import PaymentsUnavailable
from .providers.disabled import DisabledPaymentProvider
from .providers.mock import MockPaymentProvider

DISABLED = "disabled"

_PROVIDERS = {
    "mock": MockPaymentProvider,
    DISABLED: DisabledPaymentProvider,
}


def provider_name():
    return (getattr(settings, "PAYMENTS", {}).get("PROVIDER") or "mock").lower()


def get_provider():
    config = getattr(settings, "PAYMENTS", {})
    name = provider_name()

    if name == "razorpay":
        from .providers.razorpay import RazorpayProvider  # lazy: optional SDK

        return RazorpayProvider(config)

    provider_cls = _PROVIDERS.get(name)
    if provider_cls is None:
        raise ImproperlyConfigured(f"Unknown PAYMENT_PROVIDER: {name!r}")
    return provider_cls(config)


def provider_is_mock():
    return provider_name() == "mock"


def payments_enabled():
    """False when payments are switched off (PAYMENT_PROVIDER=disabled)."""
    return provider_name() != DISABLED


def ensure_payments_enabled():
    """Raise :class:`PaymentsUnavailable` (HTTP 503) when payments are off.

    Called at the start of every payment operation, before any database
    write or provider call.
    """
    if not payments_enabled():
        raise PaymentsUnavailable()
