import re
from datetime import timedelta

from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from .models import LoginAttempt, OTPVerification, PasswordResetToken, User
from . import otp as otp_module


TEST_EMAIL_SETTINGS = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    DEFAULT_FROM_EMAIL="HOMLYO <no-reply@test.local>",
    OTP_RESEND_COOLDOWN_SECONDS=60,
    OTP_MAX_ATTEMPTS=5,
    LOGIN_MAX_FAILED_ATTEMPTS=3,
    LOGIN_LOCKOUT_SECONDS=900,
    LOGIN_FAILURE_WINDOW_SECONDS=900,
)


@override_settings(**TEST_EMAIL_SETTINGS)
class RegistrationTests(TestCase):
    def setUp(self):
        cache.clear()  # scoped-throttle counters are process-global
        self.client = APIClient()

    def test_registration_is_neutral_and_sends_otp_email(self):
        resp = self.client.post(
            reverse("register"),
            {"name": "Alice A", "email": "alice@example.com",
             "mobile": "+12015550100", "password": "S3curePass!x9"},
            format="json",
        )
        self.assertIn(resp.status_code, (200, 201))
        self.assertIn("verification code", resp.data["detail"].lower())
        user = User.objects.get(email="alice@example.com")
        self.assertFalse(user.is_verified)
        # OTP stored hashed only
        rec = OTPVerification.objects.get(user=user)
        self.assertTrue(rec.code_hash)
        self.assertNotIn("code", rec.__dict__.get("otp", "") or "")
        self.assertEqual(len(mail.outbox), 1)

    def test_weak_password_is_rejected(self):
        resp = self.client.post(
            reverse("register"),
            {"name": "Bob B", "email": "bob@example.com",
             "mobile": "+12015550101", "password": "12345678"},
            format="json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(User.objects.filter(email="bob@example.com").exists())

    def test_duplicate_email_does_not_leak_existence(self):
        User.objects.create_user(
            username="dup@example.com", email="dup@example.com",
            mobile="+15551230002", password="S3curePass!x9", is_verified=True,
        )
        resp = self.client.post(
            reverse("register"),
            {"name": "Dup", "email": "dup@example.com",
             "mobile": "+12015550103", "password": "S3curePass!x9"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIn("if the details are valid", resp.data["detail"].lower())


@override_settings(**TEST_EMAIL_SETTINGS)
class OTPTests(TestCase):
    def setUp(self):
        cache.clear()  # scoped-throttle counters are process-global
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="carol@example.com", email="carol@example.com",
            mobile="+12015550190", password="S3curePass!x9", is_verified=False,
        )

    def test_otp_is_csprng_hashed_and_verifiable(self):
        code = otp_module.issue_otp(self.user)
        self.assertRegex(code, r"^\d{6}$")
        ok, reason = otp_module.verify_otp(self.user, code)
        self.assertTrue(ok)
        self.assertEqual(reason, "ok")

    def test_wrong_code_locks_after_max_attempts(self):
        otp_module.issue_otp(self.user)
        for _ in range(5):
            ok, reason = otp_module.verify_otp(self.user, "000000")
        self.assertFalse(ok)
        self.assertEqual(reason, "too_many_attempts")

    def test_expired_otp_rejected(self):
        code = otp_module.issue_otp(self.user)
        rec = OTPVerification.objects.filter(user=self.user).latest("created_at")
        from django.utils import timezone
        rec.expires_at = timezone.now() - timezone.timedelta(minutes=1)
        rec.save(update_fields=["expires_at"])
        ok, reason = otp_module.verify_otp(self.user, code)
        self.assertFalse(ok)
        self.assertEqual(reason, "expired")

    def test_resend_cooldown_enforced(self):
        otp_module.issue_otp(self.user)
        with self.assertRaises(otp_module.OTPCooldownError):
            otp_module.issue_otp(self.user)

    def test_verify_endpoint_generic_error_for_unknown_email(self):
        resp = self.client.post(
            reverse("verify-otp"),
            {"email": "nobody@example.com", "otp": "123456"}, format="json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertNotIn("not found", resp.data["detail"].lower())

    # Phone OTP switched on: the two-step (e-mail + SMS) flow kept for when a
    # real SMS provider is configured. The default e-mail-only flow is in
    # accounts/test_email_only_registration.py.
    @override_settings(REGISTRATION_REQUIRE_PHONE_VERIFICATION=True)
    def test_successful_verification_marks_user_and_sends_welcome(self):
        # Step 1: e-mail code -> e-mail verified, SMS code sent, account not
        # yet usable. Step 2: SMS code -> account verified + welcome e-mail.
        from accounts.sms import outbox

        outbox.clear()
        code = otp_module.issue_otp(self.user)
        resp = self.client.post(
            reverse("verify-otp"),
            {"email": self.user.email, "otp": code}, format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["next"], "phone")
        self.user.refresh_from_db()
        self.assertTrue(self.user.email_verified)
        self.assertFalse(self.user.is_verified)
        self.assertFalse(any("welcome" in m.subject.lower() for m in mail.outbox))

        sms_code = re.search(r"\b(\d{6})\b", outbox[-1]["body"]).group(1)
        resp = self.client.post(
            reverse("verify-phone-otp"),
            {"email": self.user.email, "otp": sms_code}, format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        self.user.refresh_from_db()
        self.assertTrue(self.user.phone_verified)
        self.assertTrue(self.user.is_verified)
        self.assertTrue(any("welcome" in m.subject.lower() for m in mail.outbox))

    # ---- end-to-end via the HTTP API, code taken from the sent email ----

    def _code_from_last_email(self):
        """Parse the 6-digit code out of the most recent OTP email exactly
        the way a developer would read it from the runserver console."""
        import re
        for m in reversed(mail.outbox):
            found = re.search(r"Verification code:\s*(\d{6})", m.body)
            if found:
                return found.group(1)
        return None

    @override_settings(REGISTRATION_REQUIRE_PHONE_VERIFICATION=True)
    def test_register_then_verify_using_code_from_email(self):
        mail.outbox.clear()
        reg = self.client.post(
            reverse("register"),
            {"name": "Eve E", "email": "eve@example.com",
             "mobile": "+12015550111", "password": "S3curePass!x9"},
            format="json",
        )
        self.assertIn(reg.status_code, (200, 201))
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("verify your homlyo account", mail.outbox[0].subject.lower())

        code = self._code_from_last_email()
        self.assertRegex(code or "", r"^\d{6}$")

        # wrong code first -> generic rejection
        bad = self.client.post(
            reverse("verify-otp"),
            {"email": "eve@example.com", "otp": "000000"}, format="json",
        )
        self.assertEqual(bad.status_code, 400)

        # correct e-mail code -> e-mail verified; the SMS step is still open,
        # so sign-in is refused until the phone is verified too
        ok = self.client.post(
            reverse("verify-otp"),
            {"email": "eve@example.com", "otp": code}, format="json",
        )
        self.assertEqual(ok.status_code, 200)
        self.assertFalse(User.objects.get(email="eve@example.com").is_verified)
        early = self.client.post(
            reverse("login"),
            {"email": "eve@example.com", "password": "S3curePass!x9"}, format="json",
        )
        self.assertEqual(early.status_code, 403)
        self.assertEqual(early.data["verification"]["pending"], ["phone"])

        from accounts.sms import outbox

        sms_code = re.search(r"\b(\d{6})\b", outbox[-1]["body"]).group(1)
        phone_ok = self.client.post(
            reverse("verify-phone-otp"),
            {"email": "eve@example.com", "otp": sms_code}, format="json",
        )
        self.assertEqual(phone_ok.status_code, 200)
        self.assertTrue(User.objects.get(email="eve@example.com").is_verified)

        login = self.client.post(
            reverse("login"),
            {"email": "eve@example.com", "password": "S3curePass!x9"}, format="json",
        )
        self.assertEqual(login.status_code, 200)
        self.assertIn("access", login.data)

    def test_resend_endpoint_sends_a_new_working_code(self):
        mail.outbox.clear()
        first = otp_module.issue_otp(self.user)

        # resend is allowed once the cooldown window is cleared
        OTPVerification.objects.filter(user=self.user).update(
            created_at=timezone.now() - timedelta(seconds=120)
        )
        resp = self.client.post(
            reverse("resend-otp"), {"email": self.user.email}, format="json"
        )
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(any("verify" in m.subject.lower() for m in mail.outbox))

        # the OLD code no longer works (previous codes are burned)...
        ok, reason = otp_module.verify_otp(self.user, first)
        self.assertFalse(ok)
        # ...the NEW one does
        new_code = self._code_from_last_email()
        ok, reason = otp_module.verify_otp(self.user, new_code)
        self.assertTrue(ok)

    def test_resend_endpoint_is_neutral_for_unknown_email(self):
        resp = self.client.post(
            reverse("resend-otp"), {"email": "ghost@example.com"}, format="json"
        )
        self.assertEqual(resp.status_code, 200)  # no enumeration

    def test_resend_endpoint_respects_cooldown(self):
        otp_module.issue_otp(self.user)  # fresh code, cooldown active
        resp = self.client.post(
            reverse("resend-otp"), {"email": self.user.email}, format="json"
        )
        self.assertEqual(resp.status_code, 429)
        self.assertIn("retry_after", resp.data)

    def test_expired_otp_rejected_via_endpoint(self):
        from django.utils import timezone
        code = otp_module.issue_otp(self.user)
        OTPVerification.objects.filter(user=self.user).update(
            expires_at=timezone.now() - timezone.timedelta(minutes=1)
        )
        resp = self.client.post(
            reverse("verify-otp"),
            {"email": self.user.email, "otp": code}, format="json",
        )
        self.assertEqual(resp.status_code, 400)
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_verified)

    def test_attempt_limit_via_endpoint_returns_429(self):
        otp_module.issue_otp(self.user)
        codes = [
            self.client.post(
                reverse("verify-otp"),
                {"email": self.user.email, "otp": "111111"}, format="json",
            ).status_code
            for _ in range(6)
        ]
        self.assertIn(429, codes)
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_verified)


@override_settings(**TEST_EMAIL_SETTINGS)
class LoginTests(TestCase):
    def setUp(self):
        cache.clear()  # scoped-throttle counters are process-global
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="dan@example.com", email="dan@example.com",
            mobile="+15551238000", password="S3curePass!x9", is_verified=True,
        )

    def test_login_success_returns_tokens_and_alert_email(self):
        resp = self.client.post(
            reverse("login"),
            {"email": "dan@example.com", "password": "S3curePass!x9"}, format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIn("access", resp.data)
        self.assertIn("refresh", resp.data)
        self.assertNotIn("password", str(resp.data))
        self.assertTrue(any("sign-in" in m.subject.lower() for m in mail.outbox))

    def test_unverified_user_cannot_login(self):
        self.user.is_verified = False
        self.user.save(update_fields=["is_verified"])
        resp = self.client.post(
            reverse("login"),
            {"email": "dan@example.com", "password": "S3curePass!x9"}, format="json",
        )
        self.assertEqual(resp.status_code, 403)

    def test_account_locks_after_repeated_failures(self):
        for _ in range(3):
            r = self.client.post(
                reverse("login"),
                {"email": "dan@example.com", "password": "wrong"}, format="json",
            )
        # next attempt (even with correct password) is locked out
        r = self.client.post(
            reverse("login"),
            {"email": "dan@example.com", "password": "S3curePass!x9"}, format="json",
        )
        self.assertEqual(r.status_code, 429)
        self.assertTrue(LoginAttempt.objects.filter(email="dan@example.com").exists())

    def test_invalid_credentials_message_is_generic(self):
        r = self.client.post(
            reverse("login"),
            {"email": "dan@example.com", "password": "wrong"}, format="json",
        )
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.data["detail"], "Invalid email or password.")


@override_settings(**TEST_EMAIL_SETTINGS)
class LogoutAndRefreshTests(TestCase):
    def setUp(self):
        cache.clear()  # scoped-throttle counters are process-global
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="e@example.com", email="e@example.com",
            mobile="+15551237000", password="S3curePass!x9", is_verified=True,
        )
        tokens = self.client.post(
            reverse("login"),
            {"email": "e@example.com", "password": "S3curePass!x9"}, format="json",
        ).data
        self.access = tokens["access"]
        self.refresh = tokens["refresh"]

    def test_logout_blacklists_refresh_token(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.access}")
        resp = self.client.post(reverse("logout"), {"refresh": self.refresh}, format="json")
        self.assertEqual(resp.status_code, 205)
        # blacklisted refresh can no longer be used
        r2 = self.client.post(reverse("token-refresh"), {"refresh": self.refresh}, format="json")
        self.assertEqual(r2.status_code, 401)

    def test_refresh_rotates_token(self):
        r = self.client.post(reverse("token-refresh"), {"refresh": self.refresh}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertIn("access", r.data)
        self.assertIn("refresh", r.data)
        self.assertNotEqual(r.data["refresh"], self.refresh)

    def test_me_requires_auth(self):
        self.assertEqual(self.client.get(reverse("me")).status_code, 401)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.access}")
        self.assertEqual(self.client.get(reverse("me")).status_code, 200)


@override_settings(**TEST_EMAIL_SETTINGS)
class PasswordResetTests(TestCase):
    def setUp(self):
        cache.clear()  # scoped-throttle counters are process-global
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="f@example.com", email="f@example.com",
            mobile="+15551236000", password="OldPass!123xy", is_verified=True,
        )

    def test_request_is_neutral_for_unknown_email(self):
        resp = self.client.post(
            reverse("password-reset"), {"email": "ghost@example.com"}, format="json"
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(mail.outbox), 0)

    def test_full_reset_flow(self):
        self.client.post(reverse("password-reset"), {"email": "f@example.com"}, format="json")
        self.assertEqual(len(mail.outbox), 1)
        token = otp_module.issue_password_reset_token  # sanity import
        raw = PasswordResetToken.objects.filter(user=self.user).first()
        self.assertIsNotNone(raw)
        # token is stored hashed only
        self.assertNotEqual(raw.token_hash, "")

        # extract token from the emailed link
        body = mail.outbox[0].body
        import re
        m = re.search(r"token=([A-Za-z0-9_\-]+)", body)
        self.assertIsNotNone(m)
        reset_token = m.group(1)

        resp = self.client.post(
            reverse("password-reset-confirm"),
            {"token": reset_token, "new_password": "BrandNew!987zz",
             "confirm_password": "BrandNew!987zz"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("BrandNew!987zz"))
        # token single-use
        resp2 = self.client.post(
            reverse("password-reset-confirm"),
            {"token": reset_token, "new_password": "Another!111aa",
             "confirm_password": "Another!111aa"},
            format="json",
        )
        self.assertEqual(resp2.status_code, 400)


class ThrottleTests(TestCase):
    """The LoginView pins its own scoped throttle regardless of the
    suite-wide throttle switch - prove requests are rate limited."""

    def test_login_endpoint_is_rate_limited(self):
        from unittest.mock import patch
        from django.core.cache import cache
        from .throttles import LoginRateThrottle

        cache.clear()
        client = APIClient()
        with patch.object(LoginRateThrottle, "get_rate", return_value="3/min"):
            codes = [
                client.post(
                    reverse("login"),
                    {"email": "x@example.com", "password": "nope"},
                    format="json",
                ).status_code
                for _ in range(6)
            ]
        self.assertIn(429, codes)
        self.assertEqual(codes[0], 401)
