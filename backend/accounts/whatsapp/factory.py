"""Return the configured WhatsApp provider (see accounts/whatsapp/__init__.py)."""

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from .providers import (
    ConsoleWhatsAppProvider,
    DisabledWhatsAppProvider,
    LocMemWhatsAppProvider,
    MetaCloudWhatsAppProvider,
    outbox,
)

_PROVIDERS = {
    "disabled": DisabledWhatsAppProvider,
    "meta": MetaCloudWhatsAppProvider,
    "console": ConsoleWhatsAppProvider,
    "locmem": LocMemWhatsAppProvider,
}

__all__ = ["get_whatsapp_provider", "outbox"]


def get_whatsapp_provider():
    config = getattr(settings, "WHATSAPP", {}) or {}
    if not config.get("ENABLED"):
        return DisabledWhatsAppProvider(config)
    name = (config.get("PROVIDER") or "meta").lower()
    provider_cls = _PROVIDERS.get(name)
    if provider_cls is None:
        raise ImproperlyConfigured(f"Unknown WHATSAPP_PROVIDER: {name!r}")
    return provider_cls(config)
