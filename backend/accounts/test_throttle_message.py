"""Rate-limit responses say what to do in plain words (shown as-is on the
sign-in, reset and OTP screens) and keep Retry-After."""

from django.test import SimpleTestCase
from rest_framework import exceptions

from config.exceptions import secure_exception_handler


class ThrottleMessageTests(SimpleTestCase):
    def _resp(self, exc):
        return secure_exception_handler(exc, {})

    def test_default_throttle_text_is_rewritten(self):
        resp = self._resp(exceptions.Throttled(wait=55))
        self.assertEqual(resp.status_code, 429)
        self.assertEqual(resp.data["detail"], "Too many attempts. Please wait 55 seconds and try again.")
        self.assertEqual(resp.data["retry_after"], 55)
        self.assertEqual(resp["Retry-After"], "55")
        self.assertNotIn("throttled", resp.data["detail"].lower())

    def test_long_waits_are_in_minutes(self):
        resp = self._resp(exceptions.Throttled(wait=600))
        self.assertEqual(resp.data["detail"], "Too many attempts. Please wait about 10 minutes and try again.")
        resp = self._resp(exceptions.Throttled(wait=61))
        self.assertIn("about 2 minutes", resp.data["detail"])

    def test_custom_throttle_message_is_kept(self):
        resp = self._resp(exceptions.Throttled(wait=30, detail="Slow down on enquiries."))
        self.assertTrue(resp.data["detail"].startswith("Slow down on enquiries."))
        self.assertEqual(resp.data["retry_after"], 30)

    def test_no_wait_known(self):
        resp = self._resp(exceptions.Throttled())
        self.assertEqual(resp.data["detail"], "Too many attempts. Please wait a moment and try again.")
