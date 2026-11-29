"""run_scheduler runs every periodic job once with --once."""

from io import StringIO

from django.core.management import call_command
from django.test import TestCase, override_settings


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class RunSchedulerTests(TestCase):
    def test_once_runs_all_jobs(self):
        out = StringIO()
        call_command("run_scheduler", "--once", stdout=out)
        text = out.getvalue()
        self.assertIn("sent=0", text)                 # send_queued_emails
        self.assertIn("Reminders sent", text)         # send_membership_reminders
        self.assertIn("Expired 0 security order", text)  # expire_subscriptions
