"""Forgot password -> e-mailed code -> new password.

Step 1  POST password-reset/             neutral answer; code + fallback link e-mailed
Step 2  POST password-reset/verify-otp/  code -> single-use reset token
Step 3  POST password-reset/confirm/     token + new password
"""

import re
from datetime import timedelta

from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from .models import OTPVerification, PasswordResetToken, User
from .tests import TEST_EMAIL_SETTINGS
from .views import NEUTRAL_RESET_MSG, RESET_OTP_ERROR

NEW_PW = "BrandNew!987zz"


def _code_from(message):
    m = re.search(r"Password reset code: (\d{6})", message.body)
    assert m, "the reset email must contain the code"
    return m.group(1)


@override_settings(**TEST_EMAIL_SETTINGS)
class PasswordResetOTPFlowTests(TestCase):
    def setUp(self):
        cache.clear()  # scoped throttles are process-global
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="reset@example.com", email="reset@example.com",
            mobile="+15551236001", password="OldPass!123xy", is_verified=True,
        )

    # -- helpers ------------------------------------------------------
    def _request(self, email="reset@example.com"):
        return self.client.post(reverse("password-reset"), {"email": email}, format="json")

    def _verify(self, otp, email="reset@example.com"):
        return self.client.post(
            reverse("password-reset-verify-otp"), {"email": email, "otp": otp}, format="json",
        )

    def _confirm(self, token, pw=NEW_PW, confirm=None):
        return self.client.post(
            reverse("password-reset-confirm"),
            {"token": token, "new_password": pw, "confirm_password": confirm or pw},
            format="json",
        )

    # -- step 1 -------------------------------------------------------
    def test_request_emails_a_code_and_never_returns_it(self):
        resp = self._request()
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["detail"], NEUTRAL_RESET_MSG)
        self.assertEqual(len(mail.outbox), 1)
        code = _code_from(mail.outbox[0])
        self.assertNotIn(code, resp.content.decode())
        # Stored hashed only.
        row = OTPVerification.objects.get(user=self.user, purpose="password_reset")
        self.assertNotEqual(row.code_hash, code)
        # The fallback link still works for people who click it.
        self.assertRegex(mail.outbox[0].body, r"/reset-password\?token=[A-Za-z0-9_\-]+")

    def test_unknown_email_gets_the_same_answer_and_no_email(self):
        resp = self._request("ghost@example.com")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["detail"], NEUTRAL_RESET_MSG)
        self.assertEqual(len(mail.outbox), 0)

    def test_inactive_account_gets_no_email(self):
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])
        self.assertEqual(self._request().status_code, 200)
        self.assertEqual(len(mail.outbox), 0)

    def test_resend_inside_the_cooldown_sends_nothing_new(self):
        self._request()
        first = _code_from(mail.outbox[0])
        resp = self._request()
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(mail.outbox), 1)
        # The first code is still the valid one.
        self.assertEqual(self._verify(first).status_code, 200)

    def test_resend_after_the_cooldown_replaces_the_old_code(self):
        self._request()
        old = _code_from(mail.outbox[0])
        OTPVerification.objects.filter(user=self.user).update(
            created_at=timezone.now() - timedelta(minutes=2),
        )
        self._request()
        self.assertEqual(len(mail.outbox), 2)
        new = _code_from(mail.outbox[1])
        if old != new:
            self.assertEqual(self._verify(old).status_code, 400)
        self.assertEqual(self._verify(new).status_code, 200)

    # -- step 2 -------------------------------------------------------
    def test_wrong_code_unknown_email_and_no_code_answer_alike(self):
        self._request()
        code = _code_from(mail.outbox[0])
        wrong = "000000" if code != "000000" else "111111"
        answers = [
            self._verify(wrong),
            self._verify(code, email="ghost@example.com"),
        ]
        other = User.objects.create_user(
            username="o@example.com", email="o@example.com", mobile="+15551236002",
            password="OldPass!123xy", is_verified=True,
        )
        answers.append(self._verify("123456", email=other.email))
        for resp in answers:
            self.assertEqual(resp.status_code, 400)
            self.assertEqual(resp.data["detail"], RESET_OTP_ERROR)
            self.assertNotIn("reset_token", resp.data)

    def test_expired_code_is_rejected(self):
        self._request()
        code = _code_from(mail.outbox[0])
        OTPVerification.objects.filter(user=self.user).update(
            expires_at=timezone.now() - timedelta(seconds=1),
        )
        resp = self._verify(code)
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.data["detail"], RESET_OTP_ERROR)

    def test_code_cannot_be_used_twice(self):
        self._request()
        code = _code_from(mail.outbox[0])
        self.assertEqual(self._verify(code).status_code, 200)
        self.assertEqual(self._verify(code).status_code, 400)

    def test_too_many_wrong_codes_locks_the_code(self):
        self._request()
        code = _code_from(mail.outbox[0])
        wrong = "000000" if code != "000000" else "111111"
        with self.settings(OTP_MAX_ATTEMPTS=3):
            for _ in range(2):
                self.assertEqual(self._verify(wrong).status_code, 400)
            self.assertEqual(self._verify(wrong).status_code, 429)
            # Even the right code no longer works.
            self.assertEqual(self._verify(code).status_code, 400)

    def test_malformed_code_is_a_field_error(self):
        resp = self._verify("12ab")
        self.assertEqual(resp.status_code, 400)
        self.assertIn("otp", resp.data["errors"])

    def test_registration_code_cannot_reset_a_password(self):
        from .otp import issue_otp

        code = issue_otp(self.user, purpose=OTPVerification.PURPOSE_REGISTER)
        self.assertEqual(self._verify(code).status_code, 400)

    # -- step 3 -------------------------------------------------------
    def test_full_flow_changes_the_password_and_voids_everything(self):
        self._request()
        link_token = re.search(r"token=([A-Za-z0-9_\-]+)", mail.outbox[0].body).group(1)
        resp = self._verify(_code_from(mail.outbox[0]))
        self.assertEqual(resp.status_code, 200)
        token = resp.data["reset_token"]

        # The new password must still pass the normal password rules.
        weak = self._confirm(token, pw="short")
        self.assertEqual(weak.status_code, 400)
        mismatch = self._confirm(token, pw=NEW_PW, confirm=NEW_PW + "x")
        self.assertEqual(mismatch.status_code, 400)

        ok = self._confirm(token)
        self.assertEqual(ok.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(NEW_PW))
        self.assertFalse(self.user.check_password("OldPass!123xy"))

        # Token, earlier link and any code are all single use / void now.
        cache.clear()  # the per-IP throttle is not what is being tested here
        self.assertEqual(self._confirm(token, pw="Another!111aa").status_code, 400)
        self.assertEqual(self._confirm(link_token, pw="Another!111aa").status_code, 400)
        self.assertFalse(PasswordResetToken.objects.filter(user=self.user, used_at__isnull=True).exists())

        # And the new password signs in.
        login = self.client.post(
            reverse("login"), {"email": "reset@example.com", "password": NEW_PW}, format="json",
        )
        self.assertEqual(login.status_code, 200)

    def test_expired_reset_token_is_rejected(self):
        self._request()
        token = self._verify(_code_from(mail.outbox[0])).data["reset_token"]
        PasswordResetToken.objects.filter(user=self.user).update(
            expires_at=timezone.now() - timedelta(seconds=1),
        )
        resp = self._confirm(token)
        self.assertEqual(resp.status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("OldPass!123xy"))

    def test_password_is_never_stored_in_plain_text(self):
        self._request()
        token = self._verify(_code_from(mail.outbox[0])).data["reset_token"]
        self._confirm(token)
        self.user.refresh_from_db()
        from django.contrib.auth.hashers import identify_hasher

        self.assertNotIn(NEW_PW, self.user.password)
        identify_hasher(self.user.password)  # raises if not a hashed value
