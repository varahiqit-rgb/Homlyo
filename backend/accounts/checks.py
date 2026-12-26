"""`manage.py check --deploy` warnings for phone verification / SMS and
display-currency configuration. They never block development."""

from django.conf import settings
from django.core.checks import Error, Tags, Warning, register


@register(Tags.security, deploy=True)
def check_sms_and_currency(app_configs, **kwargs):
    issues = []
    sms = getattr(settings, "SMS", {}) or {}
    provider = (sms.get("PROVIDER") or "disabled").lower()

    if provider == "disabled":
        issues.append(Warning(
            "SMS_PROVIDER is 'disabled': new users cannot complete phone verification, "
            "so new registrations cannot be finished.",
            hint="Configure SMS_PROVIDER=twilio with the TWILIO_* values (EXTERNAL_SERVICES.md).",
            id="homlyo.W101",
        ))
    elif provider in ("console", "locmem"):
        issues.append(Warning(
            f"SMS_PROVIDER is '{provider}': SMS codes are only logged, never delivered.",
            id="homlyo.W102",
        ))
    elif provider == "twilio":
        missing = [k for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN") if not sms.get(k)]
        if not (sms.get("TWILIO_MESSAGING_SERVICE_SID") or sms.get("TWILIO_FROM_NUMBER")):
            missing.append("TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM_NUMBER")
        if missing:
            issues.append(Error(
                f"SMS_PROVIDER=twilio but {', '.join(missing)} is not set.",
                id="homlyo.E101",
            ))

    wa = getattr(settings, "WHATSAPP", {}) or {}
    if wa.get("ENABLED"):
        wa_provider = (wa.get("PROVIDER") or "meta").lower()
        if wa_provider == "meta":
            missing = [
                f"WHATSAPP_{k}" for k in ("ACCESS_TOKEN", "PHONE_NUMBER_ID", "OTP_TEMPLATE_NAME")
                if not wa.get(k)
            ]
            if missing:
                issues.append(Error(
                    f"WHATSAPP_ENABLED=True but {', '.join(missing)} is not set; WhatsApp "
                    "codes will be refused as unavailable.",
                    hint="See 'WhatsApp OTP' in the root README.md, or set WHATSAPP_ENABLED=False.",
                    id="homlyo.E102",
                ))
        elif wa_provider in ("console", "locmem"):
            issues.append(Warning(
                f"WHATSAPP_PROVIDER is '{wa_provider}': WhatsApp codes are only logged, "
                "never delivered.",
                id="homlyo.W106",
            ))

    fx = getattr(settings, "EXCHANGE_RATES", {}) or {}
    if (fx.get("PROVIDER") or "").lower() == "openexchangerates" and not fx.get("OPENEXCHANGERATES_APP_ID"):
        issues.append(Warning(
            "EXCHANGE_RATE_PROVIDER=openexchangerates but OPENEXCHANGERATES_APP_ID is not set; "
            "prices will be shown in INR only.",
            id="homlyo.W103",
        ))
    return issues


@register(Tags.security, deploy=True)
def check_database_engine(app_configs, **kwargs):
    """The settings fall back to the local SQLite file when DATABASE_URL is
    empty or is not a postgres:// URL. In a deployment that silently means
    "not connected to the external database", so say it loudly."""
    import os

    issues = []
    engine = settings.DATABASES.get("default", {}).get("ENGINE", "")
    url = (os.getenv("DATABASE_URL") or "").strip()
    if url and not url.lower().startswith("postgres"):
        issues.append(Warning(
            "DATABASE_URL is set but is not a postgres:// URL, so it is ignored.",
            hint="Use postgres://USER:PASSWORD@HOST:PORT/NAME, or the DB_ENGINE/DB_NAME/... "
                 "variables for another engine (DATABASE_SCHEMA.md).",
            id="homlyo.W104",
        ))
    if engine.endswith("sqlite3"):
        issues.append(Warning(
            "The database is the local SQLite file, not an external database server.",
            hint="Set DATABASE_URL (or DB_NAME and related DB_* variables) for deployment.",
            id="homlyo.W105",
        ))
    return issues
