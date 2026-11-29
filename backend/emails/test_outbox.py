"""E-mail outbox: retry after failure, queue mode, back-off, give-up, body wiping."""

from datetime import timedelta
from io import StringIO
from unittest import mock

from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from .models import EmailLog, OutboundEmail
from .service import process_outbox, retry_delay, send_notification

LOCMEM = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")


def _send():
    return send_notification(event="unit_test", to="user@example.com", subject="Hello",
                             context={"intro": "Your code", "code": "123456"})


@override_settings(EMAIL_DELIVERY="immediate_retry", EMAIL_MAX_ATTEMPTS=3, **LOCMEM)
class ImmediateRetryTests(TestCase):
    def test_success_sends_now_and_queues_nothing(self):
        self.assertTrue(_send())
        self.assertEqual(len(mail.outbox), 1)
        self.assertFalse(OutboundEmail.objects.exists())

    def test_failure_is_queued_and_retried_later(self):
        with mock.patch("django.core.mail.EmailMultiAlternatives.send",
                        side_effect=ConnectionRefusedError()):
            self.assertFalse(_send())
        row = OutboundEmail.objects.get()
        self.assertEqual((row.status, row.attempts), ("queued", 1))
        self.assertGreater(row.next_attempt_at, timezone.now())

        # not due yet
        self.assertEqual(process_outbox()["sent"], 0)
        # due -> delivered, body wiped
        stats = process_outbox(now=timezone.now() + timedelta(minutes=2))
        self.assertEqual(stats["sent"], 1)
        row.refresh_from_db()
        self.assertEqual(row.status, "sent")
        self.assertEqual((row.text_body, row.html_body), ("", ""))
        self.assertIn("123456", mail.outbox[-1].body)

    def test_gives_up_after_max_attempts_and_wipes_body(self):
        with mock.patch("django.core.mail.EmailMultiAlternatives.send",
                        side_effect=ConnectionRefusedError()):
            _send()
            later = timezone.now()
            for _ in range(5):
                later += timedelta(hours=2)
                process_outbox(now=later)
        row = OutboundEmail.objects.get()
        self.assertEqual((row.status, row.attempts), ("failed", 3))
        self.assertEqual(row.text_body, "")
        self.assertTrue(EmailLog.objects.filter(status="failed").count() >= 3)


@override_settings(EMAIL_DELIVERY="queue", **LOCMEM)
class QueueModeTests(TestCase):
    def test_nothing_is_sent_in_the_request(self):
        self.assertTrue(_send())
        self.assertEqual(len(mail.outbox), 0)
        out = StringIO()
        call_command("send_queued_emails", stdout=out)
        self.assertIn("sent=1", out.getvalue())
        self.assertEqual(len(mail.outbox), 1)

    def test_a_claimed_row_is_not_sent_twice(self):
        _send()
        OutboundEmail.objects.update(status="sending")  # another worker holds it
        self.assertEqual(process_outbox()["sent"], 0)
        self.assertEqual(len(mail.outbox), 0)


@override_settings(EMAIL_DELIVERY="immediate", **LOCMEM)
class ImmediateModeTests(TestCase):
    def test_failure_is_not_queued(self):
        with mock.patch("django.core.mail.EmailMultiAlternatives.send",
                        side_effect=ConnectionRefusedError()):
            self.assertFalse(_send())
        self.assertFalse(OutboundEmail.objects.exists())


class BackoffTests(TestCase):
    def test_exponential_with_cap(self):
        self.assertEqual(retry_delay(1), timedelta(minutes=1))
        self.assertEqual(retry_delay(3), timedelta(minutes=4))
        self.assertEqual(retry_delay(20), timedelta(minutes=60))
