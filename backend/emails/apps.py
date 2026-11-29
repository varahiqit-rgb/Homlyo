from django.apps import AppConfig
from django.conf import settings
from django.core.checks import Warning as CheckWarning, register


class EmailsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "emails"
    verbose_name = "Email Notifications"

    def ready(self):
        register(check_email_configuration, "email")


def check_email_configuration(app_configs, **kwargs):
    """`manage.py check` surfaces a broken email setup early.

    A very common failure mode is deploying with the SMTP backend but no
    credentials, which makes every OTP / password-reset / receipt email
    silently fail to send. We flag it instead of letting it slip through.
    Nothing here reads or prints the credentials themselves.
    """
    problems = []

    if getattr(settings, "EMAIL_IS_SMTP", False):
        if not settings.EMAIL_HOST or settings.EMAIL_HOST == "localhost":
            problems.append(
                CheckWarning(
                    "EMAIL_BACKEND is SMTP but EMAIL_HOST is not configured.",
                    hint="Set EMAIL_HOST in the environment.",
                    id="email.W001",
                )
            )
        if not settings.EMAIL_HOST_USER or not settings.EMAIL_HOST_PASSWORD:
            problems.append(
                CheckWarning(
                    "EMAIL_BACKEND is SMTP but EMAIL_HOST_USER / "
                    "EMAIL_HOST_PASSWORD are missing - outgoing email "
                    "(OTP, password reset, receipts) will fail to send.",
                    hint="Provide EMAIL_HOST_USER and EMAIL_HOST_PASSWORD via "
                    "environment variables (never commit them).",
                    id="email.W002",
                )
            )

    return problems
