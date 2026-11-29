"""Return the configured payment provider instance."""

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from .providers.mock import MockPaymentProvider

_PROVIDERS = {
    "mock": MockPaymentProvider,
}


def get_provider():
    config = getattr(settings, "PAYMENTS", {})
    name = (config.get("PROVIDER") or "mock").lower()

    if name == "razorpay":
        from .providers.razorpay import RazorpayProvider  # lazy: optional SDK

        return RazorpayProvider(config)

    provider_cls = _PROVIDERS.get(name)
    if provider_cls is None:
        raise ImproperlyConfigured(f"Unknown PAYMENT_PROVIDER: {name!r}")
    return provider_cls(config)


def provider_is_mock():
    return (getattr(settings, "PAYMENTS", {}).get("PROVIDER") or "mock").lower() == "mock"
