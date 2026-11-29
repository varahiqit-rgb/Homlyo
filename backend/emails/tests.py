from django.core import mail
from django.test import TestCase, override_settings

from .models import EmailLog
from .service import send_notification
from . import events


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    DEFAULT_FROM_EMAIL="HOMLYO <no-reply@test.local>",
)
class EmailServiceTests(TestCase):
    def test_sends_html_and_text_to_single_recipient(self):
        ok = send_notification(
            event="unit_test",
            to="user@example.com",
            subject="Hello",
            context={"intro": "Body text"},
        )
        self.assertTrue(ok)
        self.assertEqual(len(mail.outbox), 1)
        msg = mail.outbox[0]
        self.assertEqual(msg.to, ["user@example.com"])
        self.assertEqual(msg.from_email, "HOMLYO <no-reply@test.local>")
        self.assertTrue(msg.body.strip())
        self.assertEqual(len(msg.alternatives), 1)
        self.assertEqual(msg.alternatives[0][1], "text/html")
        self.assertEqual(EmailLog.objects.filter(event="unit_test", status="sent").count(), 1)

    def test_invalid_recipient_is_rejected_without_raising(self):
        self.assertFalse(
            send_notification(event="unit_test", to="not-an-email", subject="x", context={})
        )
        self.assertFalse(
            send_notification(event="unit_test", to="", subject="x", context={})
        )
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(EmailLog.objects.filter(status="failed").count(), 2)

    @override_settings(EMAIL_BACKEND="emails.tests.BrokenEmailBackend")
    def test_delivery_failure_is_swallowed_and_logged(self):
        ok = send_notification(event="unit_test", to="user@example.com", subject="x", context={})
        self.assertFalse(ok)
        self.assertEqual(EmailLog.objects.filter(event="unit_test", status="failed").count(), 1)
        # error column must not contain anything secret - just an exception name
        row = EmailLog.objects.get(event="unit_test", status="failed")
        self.assertNotIn("password", row.error.lower())

    def test_event_helpers_do_not_raise_and_emit_one_mail(self):
        class U:
            email = "owner@example.com"
            name = "Owner"
            pk = 1

        events.send_password_changed(U(), ip="1.2.3.4")
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("password", mail.outbox[0].subject.lower())

    def test_plaintext_body_is_7bit_readable_and_short_lined(self):
        """Regression: a long line in the rendered text used to force the
        whole part to base64, hiding the OTP in the dev console."""
        class U:
            email = "user@example.com"
            name = "Person With A Long Name"
            pk = 1

        events.send_email_verification_otp(U(), "482913", expiry_minutes=5)
        msg = mail.outbox[0]

        # every plain-text line stays within email width -> stays 7bit
        for line in msg.body.splitlines():
            self.assertLessEqual(len(line), 78, line)

        # the code is present *verbatim* in the plain-text part
        self.assertIn("482913", msg.body)
        self.assertIn("Verification code", msg.body)

        # and Django serialises it as 7bit (not base64), so it prints
        # readable in the runserver console
        text_part = msg.message().get_payload()[0]
        self.assertEqual(
            text_part.get("Content-Transfer-Encoding", "").lower(), "7bit"
        )
        raw = msg.message().as_bytes().decode("utf-8", "replace")
        self.assertIn("Verification code: 482913", raw)


class BrokenEmailBackend:
    def __init__(self, *a, **k):
        pass

    def send_messages(self, *a, **k):
        raise RuntimeError("smtp auth failed for hidden-user with hidden-password")

    def open(self, *a, **k):
        return True

    def close(self, *a, **k):
        return None
