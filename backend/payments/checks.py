"""`python manage.py check --deploy` warnings for external integrations.

They never block development; they flag configuration that would be wrong
on a production server (sandbox payments, console e-mail, local cache...).
"""

from django.conf import settings
from django.core.checks import Error, Tags, Warning, register

DEFAULT_MOCK_SECRET = "homlyo-dev-mock-secret"


@register(Tags.security, deploy=True)
def check_integrations(app_configs, **kwargs):
    issues = []
    payments = getattr(settings, "PAYMENTS", {})
    provider = (payments.get("PROVIDER") or "mock").lower()

    if provider == "mock":
        issues.append(Warning(
            "PAYMENT_PROVIDER is 'mock': payments are simulated and no money is collected.",
            hint="Set PAYMENT_PROVIDER=razorpay with RAZORPAY_* keys (see EXTERNAL_SERVICES.md).",
            id="homlyo.W001",
        ))
        if payments.get("MOCK_SECRET") == DEFAULT_MOCK_SECRET:
            issues.append(Warning(
                "PAYMENT_MOCK_SECRET uses the public development default.",
                id="homlyo.W002",
            ))
    elif provider == "disabled":
        issues.append(Warning(
            "PAYMENT_PROVIDER is 'disabled': payments are switched off and every "
            "payment request answers 503.",
            hint="Set PAYMENT_PROVIDER=razorpay with RAZORPAY_* keys to take payments.",
            id="homlyo.W008",
        ))
    elif provider == "razorpay":
        missing = [k for k in ("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET")
                   if not payments.get(k)]
        if missing:
            issues.append(Error(
                f"Razorpay is selected but {', '.join(missing)} is not set.",
                id="homlyo.E001",
            ))
        if payments.get("MODE") != "live":
            issues.append(Warning(
                "PAYMENT_MODE is not 'live': Razorpay test keys collect no real money.",
                id="homlyo.W003",
            ))

    if not getattr(settings, "EMAIL_IS_SMTP", False):
        issues.append(Warning(
            "EMAIL_BACKEND is not SMTP: OTP and notification e-mails will not be delivered.",
            hint="Configure EMAIL_HOST / EMAIL_HOST_USER / EMAIL_HOST_PASSWORD.",
            id="homlyo.W004",
        ))

    backend = settings.CACHES.get("default", {}).get("BACKEND", "")
    if backend.endswith("LocMemCache"):
        issues.append(Warning(
            "The default cache is per-process memory: rate limits are not shared "
            "between worker processes.",
            hint="Set CACHE_URL=redis://... (requires the redis package).",
            id="homlyo.W005",
        ))

    if getattr(settings, "MEMBERSHIP_REMINDER_SCHEDULER", False):
        issues.append(Warning(
            "MEMBERSHIP_REMINDER_SCHEDULER is on: every worker process runs its own reminder sweep.",
            hint="Turn it off and schedule `manage.py send_membership_reminders` instead.",
            id="homlyo.W006",
        ))

    frontend = getattr(settings, "FRONTEND_BASE_URL", "")
    if frontend.startswith("http://localhost") or frontend.startswith("http://127.0.0.1"):
        issues.append(Warning(
            "FRONTEND_BASE_URL points at localhost: links in e-mails will not work for users.",
            id="homlyo.W007",
        ))
    return issues
