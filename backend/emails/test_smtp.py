import smtplib
from io import StringIO
from unittest import mock

from django.core import mail
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from .models import EmailLog
from .service import describe_smtp_error, send_notification

LOCMEM = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    EMAIL_IS_SMTP=False,
    DEFAULT_FROM_EMAIL="HOMLYO <no-reply@test.local>",
)


@override_settings(**LOCMEM)
class SendTestEmailCommandTests(TestCase):
    def test_sends_one_message_to_the_given_address(self):
        out = StringIO()
        call_command("send_test_email", "--to", "inbox@example.com", stdout=out)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["inbox@example.com"])
        self.assertIn("Test e-mail sent", out.getvalue())

    def test_requires_recipient_unless_check_only(self):
        with self.assertRaises(CommandError):
            call_command("send_test_email", stdout=StringIO())

    def test_rejects_invalid_recipient(self):
        with self.assertRaises(CommandError):
            call_command("send_test_email", "--to", "not-an-email", stdout=StringIO())

    @override_settings(
        EMAIL_IS_SMTP=True, EMAIL_HOST="smtp.gmail.com", EMAIL_PORT=587,
        EMAIL_HOST_USER="owner@gmail.com", EMAIL_HOST_PASSWORD="super-secret-app-pw",
    )
    def test_auth_failure_is_reported_without_secrets(self):
        out = StringIO()
        error = smtplib.SMTPAuthenticationError(535, b"owner@gmail.com super-secret-app-pw rejected")
        with mock.patch(
            "django.core.mail.backends.locmem.EmailBackend.open", side_effect=error, create=True,
        ):
            with self.assertRaises(CommandError) as ctx:
                call_command("send_test_email", "--to", "inbox@example.com", stdout=out)
        text = str(ctx.exception) + out.getvalue()
        self.assertIn("SMTPAuthenticationError (535)", text)
        self.assertIn("App Password", text)
        self.assertNotIn("super-secret-app-pw", text)
        self.assertIn("password     : (set)", out.getvalue())


@override_settings(**LOCMEM)
class DeliveryFailureLoggingTests(TestCase):
    def test_failure_log_never_contains_otp_or_server_text(self):
        error = smtplib.SMTPAuthenticationError(535, b"secret-detail")
        with mock.patch(
            "django.core.mail.EmailMultiAlternatives.send", side_effect=error,
        ), self.assertLogs("homlyo", level="ERROR") as logs:
            ok = send_notification(
                event="email_verification_otp", to="user@example.com",
                subject="Verify", context={"code": "482913"},
            )
        self.assertFalse(ok)
        joined = "\n".join(logs.output)
        self.assertNotIn("482913", joined)
        self.assertNotIn("secret-detail", joined)
        self.assertNotIn("user@example.com", joined)  # recipient is masked
        log = EmailLog.objects.get(event="email_verification_otp")
        self.assertEqual(log.error, "SMTPAuthenticationError (535)")

    def test_describe_smtp_error_uses_type_and_code_only(self):
        self.assertEqual(describe_smtp_error(TimeoutError("host x")), "TimeoutError")
        self.assertEqual(
            describe_smtp_error(smtplib.SMTPRecipientsRefused({"a@b.c": (550, b"x")})),
            "SMTPRecipientsRefused",
        )
