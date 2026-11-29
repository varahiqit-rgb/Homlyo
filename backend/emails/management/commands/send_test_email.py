"""Verify outgoing e-mail (SMTP connectivity + a real test message).

Usage (from backend/, with the venv active):

    python manage.py send_test_email --to you@example.com
    python manage.py send_test_email --check-only        # login only, no mail

The configuration summary never prints EMAIL_HOST_PASSWORD, and errors are
reported by exception type / SMTP status code only.
"""

from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from django.utils import timezone

from emails.service import _mask, describe_smtp_error, smtp_error_hint


class Command(BaseCommand):
    help = "Check SMTP connectivity and send a test e-mail through the configured backend."

    def add_arguments(self, parser):
        parser.add_argument("--to", help="Recipient address for the test e-mail.")
        parser.add_argument(
            "--check-only", action="store_true",
            help="Only connect and authenticate to the SMTP server; send nothing.",
        )

    def handle(self, *args, to=None, check_only=False, **options):
        self._print_config()

        if not check_only:
            if not to:
                raise CommandError("Pass --to <address> (or --check-only).")
            try:
                validate_email(to)
            except ValidationError:
                raise CommandError("--to is not a valid e-mail address.")

        if not settings.EMAIL_IS_SMTP:
            self.stdout.write(self.style.WARNING(
                "EMAIL_BACKEND is not SMTP: nothing will reach a real inbox. Fill in "
                "EMAIL_HOST, EMAIL_HOST_USER and EMAIL_HOST_PASSWORD in backend/.env "
                "(EMAIL_BACKEND blank/auto) to enable SMTP."
            ))
            if check_only:
                return

        # 1) Connect + authenticate.
        connection = get_connection(fail_silently=False)
        try:
            connection.open()
        except Exception as exc:
            self._fail("Could not connect/authenticate", exc)
        if settings.EMAIL_IS_SMTP:
            self.stdout.write(self.style.SUCCESS("SMTP connection and login OK."))

        if check_only:
            connection.close()
            return

        # 2) Send a real message.
        brand = getattr(settings, "EMAIL_BRAND_NAME", "HOMLYO")
        stamp = timezone.localtime().strftime("%Y-%m-%d %H:%M:%S %Z")
        message = EmailMultiAlternatives(
            subject=f"{brand} SMTP test ({stamp})",
            body=(
                f"This is a test e-mail from your {brand} backend.\n\n"
                f"If you can read this, outgoing e-mail is working.\nSent: {stamp}\n"
            ),
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[to],
            connection=connection,
            headers={"X-HOMLYO-Event": "smtp_test"},
        )
        message.attach_alternative(
            f"<p>This is a test e-mail from your <strong>{brand}</strong> backend.</p>"
            f"<p>If you can read this, outgoing e-mail is working.<br>Sent: {stamp}</p>",
            "text/html",
        )
        try:
            sent = message.send(fail_silently=False)
        except Exception as exc:
            self._fail("Sending failed", exc)
        finally:
            connection.close()

        if not sent:
            raise CommandError("The backend reported that 0 messages were sent.")
        where = "Check the inbox (and Spam folder) of" if settings.EMAIL_IS_SMTP else "Printed above for"
        self.stdout.write(self.style.SUCCESS(f"Test e-mail sent. {where} {_mask(to)}."))

    def _print_config(self):
        user = settings.EMAIL_HOST_USER
        self.stdout.write("E-mail configuration:")
        self.stdout.write(f"  backend      : {settings.EMAIL_BACKEND}")
        if settings.EMAIL_IS_SMTP:
            self.stdout.write(f"  host:port    : {settings.EMAIL_HOST}:{settings.EMAIL_PORT}")
            self.stdout.write(
                f"  TLS / SSL    : {settings.EMAIL_USE_TLS} / {settings.EMAIL_USE_SSL}"
            )
            self.stdout.write(f"  user         : {_mask(user) if user else '(not set)'}")
            self.stdout.write(
                f"  password     : {'(set)' if settings.EMAIL_HOST_PASSWORD else '(not set)'}"
            )
        self.stdout.write(f"  from         : {settings.DEFAULT_FROM_EMAIL}")
        self.stdout.write(f"  delivery     : {settings.EMAIL_DELIVERY}")

    def _fail(self, what, exc):
        hint = smtp_error_hint(exc)
        detail = describe_smtp_error(exc) + (f" - {hint}" if hint else "")
        raise CommandError(f"{what}: {detail}") from None
