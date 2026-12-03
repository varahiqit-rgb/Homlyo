"""E-mail-only registration (the default while no real SMS/WhatsApp provider
is configured: REGISTRATION_REQUIRE_PHONE_VERIFICATION=False).

Registration still requires name, e-mail, mobile number (+ country) and
password. The e-mail OTP alone completes it; no SMS/WhatsApp code is sent and
the stored number stays phone_verified=False. The two-step (e-mail + SMS)
flow is covered with the setting switched on in test_international.py,
test_phone_otp.py and tests.py.
"""

import re
from datetime import timedelta

from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from .models import OTPVerification, User
from .sms import outbox as sms_outbox
from .verification import phone_verification_required, verification_state
from .whatsapp import outbox as wa_outbox

PASSWORD = "S3curePass!x9"

SETTINGS = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    OTP_RESEND_COOLDOWN_SECONDS=60,
    OTP_MAX_ATTEMPTS=5,
    LOGIN_MAX_FAILED_ATTEMPTS=5,
    REGISTRATION_REQUIRE_PHONE_VERIFICATION=False,
)


def email_code():
    for m in reversed(mail.outbox):
        found = re.search(r"Verification code:\s*(\d{6})", m.body)
        if found:
            return found.group(1)
    return None


class DefaultSettingTests(TestCase):
    def test_phone_verification_is_off_by_default(self):
        # The project default (no .env override in tests) is e-mail-only.
        self.assertFalse(phone_verification_required())


@override_settings(**SETTINGS)
class EmailOnlyRegistrationTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()
        sms_outbox.clear()
        wa_outbox.clear()
        self.client = APIClient()

    # -- helpers ----------------------------------------------------------
    def register(self, email="new@example.com", mobile="07400 123456", country="GB",
                 name="New User", password=PASSWORD):
        data = {"name": name, "email": email, "mobile": mobile, "password": password}
        if country is not None:
            data["country"] = country
        return self.client.post(reverse("register"), data, format="json")

    def verify_email(self, email="new@example.com", code=None):
        return self.client.post(
            reverse("verify-otp"), {"email": email, "otp": code or email_code()},
            format="json",
        )

    def login(self, email="new@example.com", password=PASSWORD):
        return self.client.post(
            reverse("login"), {"email": email, "password": password}, format="json",
        )

    def assert_no_phone_code_sent(self):
        self.assertEqual(sms_outbox, [])
        self.assertEqual(wa_outbox, [])
        self.assertFalse(
            OTPVerification.objects.filter(
                purpose__in=OTPVerification.PHONE_PURPOSES
            ).exists()
        )

    # -- registration ------------------------------------------------------
    def test_registration_saves_name_email_mobile_and_country(self):
        r = self.register()
        self.assertEqual(r.status_code, 200, r.data)
        user = User.objects.get(email="new@example.com")
        self.assertEqual(user.name, "New User")
        self.assertEqual(user.mobile, "+447400123456")        # stored in E.164
        self.assertEqual(user.phone_country, "GB")
        self.assertTrue(user.check_password(PASSWORD))
        self.assertFalse(user.is_verified)
        self.assertFalse(user.email_verified)
        self.assertFalse(user.phone_verified)
        # Only the e-mail code is sent.
        self.assertEqual(len(mail.outbox), 1)
        self.assert_no_phone_code_sent()

    def test_international_number_in_e164_form_is_accepted(self):
        r = self.register(email="intl@example.com", mobile="+1 201 555 0123", country=None)
        self.assertEqual(r.status_code, 200, r.data)
        user = User.objects.get(email="intl@example.com")
        self.assertEqual((user.mobile, user.phone_country), ("+12015550123", "US"))

    def test_mobile_number_is_required(self):
        r = self.client.post(
            reverse("register"),
            {"name": "No Phone", "email": "nophone@example.com", "password": PASSWORD},
            format="json",
        )
        self.assertEqual(r.status_code, 400)
        self.assertIn("mobile", r.data.get("errors", r.data))
        self.assertFalse(User.objects.filter(email="nophone@example.com").exists())

    def test_blank_mobile_number_is_rejected(self):
        r = self.register(email="blank@example.com", mobile="", country="GB")
        self.assertEqual(r.status_code, 400)
        self.assertFalse(User.objects.filter(email="blank@example.com").exists())

    def test_invalid_mobile_number_is_rejected(self):
        for mobile, country in (("12345", "GB"), ("not-a-number", "IN"), ("+44 12", None)):
            with self.subTest(mobile=mobile):
                r = self.register(email="bad@example.com", mobile=mobile, country=country)
                self.assertEqual(r.status_code, 400)
                self.assertIn("mobile", r.data.get("errors", r.data))
        self.assertFalse(User.objects.filter(email="bad@example.com").exists())

    def test_duplicate_mobile_number_creates_no_second_account(self):
        self.register(email="first@example.com", mobile="+44 7400 123456", country=None)
        r = self.register(email="second@example.com", mobile="07400123456", country="GB")
        # Neutral answer (no enumeration), but no second account.
        self.assertEqual(r.status_code, 200)
        self.assertFalse(User.objects.filter(email="second@example.com").exists())
        self.assertEqual(User.objects.filter(mobile="+447400123456").count(), 1)

    def test_number_of_an_existing_verified_account_cannot_be_reused(self):
        User.objects.create_user(
            username="owner@example.com", email="owner@example.com", mobile="+447400123456",
            password=PASSWORD, is_verified=True, email_verified=True,
        )
        r = self.register(email="other@example.com", mobile="07400 123456", country="GB")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(User.objects.filter(email="other@example.com").exists())

    # -- e-mail verification completes registration -------------------------
    def test_email_otp_alone_completes_registration(self):
        self.register()
        r = self.verify_email()
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["next"], "login")
        self.assertEqual(r.data["verification"]["pending"], [])
        self.assertTrue(r.data["verification"]["is_verified"])

        user = User.objects.get(email="new@example.com")
        self.assertTrue(user.email_verified)
        self.assertIsNotNone(user.email_verified_at)
        self.assertTrue(user.is_verified)
        # Never marked verified without a real phone code.
        self.assertFalse(user.phone_verified)
        self.assertIsNone(user.phone_verified_at)
        self.assertEqual(user.mobile, "+447400123456")
        self.assert_no_phone_code_sent()
        self.assertTrue(any("welcome" in m.subject.lower() for m in mail.outbox))

    def test_wrong_email_code_does_not_verify(self):
        self.register()
        r = self.verify_email(code="000000")
        self.assertEqual(r.status_code, 400)
        user = User.objects.get(email="new@example.com")
        self.assertFalse(user.is_verified)
        self.assertFalse(user.email_verified)

    # -- login ------------------------------------------------------------
    def test_user_signs_in_after_email_verification_with_unverified_phone(self):
        self.register()
        self.verify_email()
        r = self.login()
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIn("access", r.data)
        self.assertTrue(r.data["user"]["is_verified"])
        self.assertFalse(r.data["user"]["phone_verified"])
        self.assertFalse(r.data["user"]["can_access_admin_panel"])
        self.assert_no_phone_code_sent()

    def test_login_before_email_verification_is_refused_and_asks_for_email_only(self):
        self.register()
        # Past the resend cooldown of the code sent at registration.
        OTPVerification.objects.update(created_at=timezone.now() - timedelta(seconds=120))
        mail.outbox.clear()
        r = self.login()
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data["code"], "account_unverified")
        self.assertEqual(r.data["verification"]["pending"], ["email"])
        self.assertEqual(len(mail.outbox), 1)           # a fresh e-mail code
        self.assert_no_phone_code_sent()

    def test_account_stuck_on_the_old_phone_step_can_now_sign_in(self):
        # Verified its e-mail while the phone OTP was still required.
        User.objects.create_user(
            username="stuck@example.com", email="stuck@example.com", mobile="+447400123499",
            password=PASSWORD, is_verified=False, email_verified=True, phone_verified=False,
        )
        r = self.login(email="stuck@example.com")
        self.assertEqual(r.status_code, 200, r.data)
        user = User.objects.get(email="stuck@example.com")
        self.assertTrue(user.is_verified)
        self.assertFalse(user.phone_verified)
        self.assert_no_phone_code_sent()

    def test_wrong_password_never_upgrades_a_stuck_account(self):
        User.objects.create_user(
            username="stuck@example.com", email="stuck@example.com", mobile="+447400123499",
            password=PASSWORD, is_verified=False, email_verified=True, phone_verified=False,
        )
        r = self.login(email="stuck@example.com", password="Wrong-password-1")
        self.assertEqual(r.status_code, 401)
        self.assertFalse(User.objects.get(email="stuck@example.com").is_verified)

    def test_inactive_account_is_not_upgraded(self):
        User.objects.create_user(
            username="off@example.com", email="off@example.com", mobile="+447400123498",
            password=PASSWORD, is_verified=False, email_verified=True, is_active=False,
        )
        r = self.login(email="off@example.com")
        self.assertEqual(r.status_code, 401)
        self.assertFalse(User.objects.get(email="off@example.com").is_verified)

    # -- admin rules unchanged --------------------------------------------
    def test_admin_access_still_follows_the_account(self):
        admin = User.objects.create_user(
            username="admin@example.com", email="admin@example.com", mobile="+447400123497",
            password=PASSWORD, is_verified=True, email_verified=True, role="admin",
        )
        self.assertFalse(admin.phone_verified)
        r = self.login(email="admin@example.com")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data["user"]["can_access_admin_panel"])
        authed = APIClient()
        authed.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
        self.assertEqual(authed.get("/api/admin/me/").status_code, 200)

        # A normal user verified by e-mail only gets no admin access.
        self.register()
        self.verify_email()
        r = self.login()
        user_client = APIClient()
        user_client.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
        self.assertEqual(user_client.get("/api/admin/me/").status_code, 403)

    def test_unverified_admin_still_cannot_sign_in_or_use_the_admin_panel(self):
        admin = User.objects.create_user(
            username="newadmin@example.com", email="newadmin@example.com",
            mobile="+447400123496", password=PASSWORD, is_verified=False,
            email_verified=False, role="admin",
        )
        self.assertFalse(admin.can_access_admin_panel)
        r = self.login(email="newadmin@example.com")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data["verification"]["pending"], ["email"])

    def test_registration_cannot_grant_a_role(self):
        r = self.client.post(reverse("register"), {
            "name": "Sneaky", "email": "sneaky@example.com", "mobile": "07400 123495",
            "country": "GB", "password": PASSWORD, "role": "admin", "is_superuser": True,
            "is_verified": True, "phone_verified": True,
        }, format="json")
        self.assertEqual(r.status_code, 200)
        user = User.objects.get(email="sneaky@example.com")
        self.assertEqual(user.role, "user")
        self.assertFalse(user.is_superuser)
        self.assertFalse(user.is_verified)
        self.assertFalse(user.phone_verified)

    # -- SMS / WhatsApp kept, but not required -----------------------------
    def test_phone_otp_endpoints_are_still_available(self):
        for name in ("verify-phone-otp", "resend-phone-otp", "login-otp-request",
                     "login-otp-verify", "otp-channels"):
            with self.subTest(name=name):
                self.assertTrue(reverse(name))
        r = self.client.get(reverse("otp-channels"))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(r.data), {"sms", "whatsapp"})

    def test_mobile_sign_in_still_requires_a_verified_number(self):
        # An e-mail-only account's number was never proven, so it cannot be
        # used to sign in by phone code.
        self.register()
        self.verify_email()
        r = self.client.post(
            reverse("login-otp-request"),
            {"mobile": "+447400123456", "channel": "sms"}, format="json",
        )
        self.assertEqual(r.status_code, 200)            # neutral answer
        self.assert_no_phone_code_sent()

    @override_settings(REGISTRATION_REQUIRE_PHONE_VERIFICATION=True)
    def test_switching_the_setting_on_requires_the_phone_step_again(self):
        self.register()
        r = self.verify_email()
        self.assertEqual(r.data["next"], "phone")
        user = User.objects.get(email="new@example.com")
        self.assertFalse(user.is_verified)
        self.assertEqual(verification_state(user)["pending"], ["phone"])
        self.assertEqual(len(sms_outbox), 1)             # SMS code sent now
