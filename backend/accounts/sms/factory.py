"""Return the configured SMS provider (see accounts/sms/__init__.py)."""

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from .providers import (
    ConsoleSMSProvider,
    DisabledSMSProvider,
    LocMemSMSProvider,
    TwilioSMSProvider,
    outbox,
)

_PROVIDERS = {
    "console": ConsoleSMSProvider,
    "locmem": LocMemSMSProvider,
    "twilio": TwilioSMSProvider,
    "disabled": DisabledSMSProvider,
}

__all__ = ["get_sms_provider", "outbox", "sms_is_simulated"]


def _config():
    return getattr(settings, "SMS", {}) or {}


def get_sms_provider():
    config = _config()
    name = (config.get("PROVIDER") or "disabled").lower()
    provider_cls = _PROVIDERS.get(name)
    if provider_cls is None:
        raise ImproperlyConfigured(f"Unknown SMS_PROVIDER: {name!r}")
    return provider_cls(config)


def sms_is_simulated():
    return get_sms_provider().simulated
