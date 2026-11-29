"""
Developer helper to exercise the OTP email pipeline end to end.

    python manage.py send_test_otp you@example.com

It issues a real (CSPRNG, hashed-at-rest, attempt-limited, expiring) OTP
for the given e-mail and sends the verification email through whatever
EMAIL_BACKEND is configured:

  * console backend  -> the full email prints in this terminal, with the
                        6-digit code shown in clear text in the
                        text/plain part.
  * SMTP backend     -> the email is delivered to the address.

The command NEVER prints the raw code itself - that only comes from the
email (which is the single source of truth). Use --show-code in DEBUG to
also echo it here for convenience.
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils.crypto import get_random_string

from accounts.models import OTPVerification, User
from accounts.otp import issue_otp
from emails import events as email_events


class Command(BaseCommand):
    help = "Issue an OTP for an email and send the verification email (dev tool)."

    def add_arguments(self, parser):
        parser.add_argument("email", help="Recipient email address")
        parser.add_argument(
            "--create",
            action="store_true",
            help="Create a throwaway unverified user if the email has none.",
        )
        parser.add_argument(
            "--show-code",
            action="store_true",
            help="Also print the raw code here (DEBUG only).",
        )

    def handle(self, *args, **opts):
        email = opts["email"].strip().lower()
        user = User.objects.filter(email__iexact=email).first()

        if user is None:
            if not opts["create"]:
                raise CommandError(
                    f"No user with email {email!r}. Re-run with --create to make one."
                )
            user = User.objects.create_user(
                username=email,
                email=email,
                name="OTP Test User",
                mobile=f"+1{User.objects.count():010d}",
                password=get_random_string(24),
                is_verified=False,
            )
            self.stdout.write(self.style.WARNING(f"Created throwaway user {email}"))

        # issue_otp burns older active codes, enforces the resend cooldown,
        # stores only a keyed hash, and sets the TTL.
        code = issue_otp(user, purpose=OTPVerification.PURPOSE_REGISTER, enforce_cooldown=False)
        sent = email_events.send_email_verification_otp(
            user, code, expiry_minutes=max(1, settings.OTP_TTL_SECONDS // 60)
        )

        self.stdout.write(f"EMAIL_BACKEND     : {settings.EMAIL_BACKEND}")
        self.stdout.write(f"DEFAULT_FROM_EMAIL: {settings.DEFAULT_FROM_EMAIL}")
        self.stdout.write(f"Recipient         : {email}")
        self.stdout.write(
            self.style.SUCCESS("Verification email sent.")
            if sent
            else self.style.ERROR("send_email_verification_otp() returned False - check logs.")
        )

        if opts["show_code"]:
            if settings.DEBUG:
                self.stdout.write(self.style.WARNING(f"[DEBUG] code = {code}"))
            else:
                self.stdout.write(self.style.ERROR("--show-code ignored (DEBUG is off)"))

        self.stdout.write(
            "\nVerify it with:\n"
            f'  curl -X POST http://127.0.0.1:8000/api/accounts/verify-otp/ '
            f'-H "Content-Type: application/json" '
            f"-d '{{\"email\":\"{email}\",\"otp\":\"<code-from-email>\"}}'"
        )
