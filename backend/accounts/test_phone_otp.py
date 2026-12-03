"""Phone OTP by SMS and WhatsApp: registration verification and mobile sign-in.

Every provider is mocked (locmem outboxes or a stubbed HTTP call); no test
contacts Twilio or Meta.
"""

import re
from datetime import timedelta
from unittest import mock

from django.core import mail
from django.core.cache import cache
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from .models import LoginAttempt, OTPVerification, User
from .otp import issue_otp
from .sms import outbox as sms_outbox
from .whatsapp import outbox as wa_outbox
from .whatsapp.base import WhatsAppDeliveryError, WhatsAppUnavailableError
from .whatsapp.factory import get_whatsapp_provider
from .whatsapp.providers import MetaCloudWhatsAppProvider

PASSWORD = "S3curePass!x9"
SETTINGS = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    OTP_RESEND_COOLDOWN_SECONDS=60,
    OTP_MAX_ATTEMPTS=5,
    LOGIN_MAX_FAILED_ATTEMPTS=5,
)
WA_OFF = dict(WHATSAPP={"ENABLED": False})
# Enabled, but the Meta credentials are missing -> unavailable, never "sent".
WA_UNCONFIGURED = dict(WHATSAPP={"ENABLED": True, "PROVIDER": "meta"})
META_CONFIG = {
    "ENABLED": True, "PROVIDER": "meta", "ACCESS_TOKEN": "test-token-not-real",
    "PHONE_NUMBER_ID": "1234567890", "API_VERSION": "v21.0",
    "OTP_TEMPLATE_NAME": "homlyo_otp", "OTP_TEMPLATE_LANGUAGE": "en_US",
    "OTP_TEMPLATE_HAS_BUTTON": True,
}


def email_code():
    for m in reversed(mail.outbox):
        found = re.search(r"Verification code:\s*(\d{6})", m.body)
        if found:
            return found.group(1)
    return None


def sms_code():
    return re.search(r"\b(\d{6})\b", sms_outbox[-1]["body"]).group(1)


def wa_code():
    return wa_outbox[-1]["code"]


class PhoneOTPTestCase(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()
        sms_outbox.clear()
        wa_outbox.clear()
        self.client = APIClient()

    # -- helpers ----------------------------------------------------------
    def make_user(self, email="owner@example.com", mobile="+447400123456", **extra):
        fields = dict(
            username=email, email=email, name="Owner", mobile=mobile, phone_country="GB",
            password=PASSWORD, is_verified=True, email_verified=True, phone_verified=True,
        )
        fields.update(extra)
        return User.objects.create_user(**fields)

    def register(self, email, mobile):
        return self.client.post(
            reverse("register"),
            {"name": "New User", "email": email, "mobile": mobile, "password": PASSWORD},
            format="json",
        )

    def verify_email(self, email, **extra):
        return self.client.post(
            reverse("verify-otp"), {"email": email, "otp": email_code(), **extra}, format="json",
        )

    def request_login(self, mobile="+447400123456", channel="sms", **extra):
        return self.client.post(
            reverse("login-otp-request"),
            {"mobile": mobile, "channel": channel, **extra}, format="json",
        )

    def verify_login(self, otp, mobile="+447400123456", **extra):
        return self.client.post(
            reverse("login-otp-verify"), {"mobile": mobile, "otp": otp, **extra}, format="json",
        )


# ======================================================================
# registration: choose SMS or WhatsApp for the phone step
# ======================================================================

# Phone OTP switched on: SMS/WhatsApp registration verification kept for
# when real providers are configured.
@override_settings(**SETTINGS)
@override_settings(REGISTRATION_REQUIRE_PHONE_VERIFICATION=True)
class RegistrationPhoneChannelTests(PhoneOTPTestCase):
    def test_sms_registration_verification(self):
        self.register("sms@example.com", "+447400123460")
        r = self.verify_email("sms@example.com", phone_channel="sms")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["sms_sent"])
        self.assertEqual(r.data["phone_channel"], "sms")
        self.assertEqual(wa_outbox, [])
        r = self.client.post(reverse("verify-phone-otp"),
                             {"email": "sms@example.com", "otp": sms_code()}, format="json")
        self.assertEqual(r.status_code, 200)
        user = User.objects.get(email="sms@example.com")
        self.assertTrue(user.is_verified and user.email_verified and user.phone_verified)

    def test_whatsapp_registration_verification(self):
        self.register("wa@example.com", "+447400123461")
        r = self.verify_email("wa@example.com", phone_channel="whatsapp")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["sms_sent"])
        self.assertEqual(r.data["phone_channel"], "whatsapp")
        self.assertEqual(sms_outbox, [])                 # nothing went by SMS
        self.assertEqual(wa_outbox[-1]["to"], "+447400123461")
        record = OTPVerification.objects.get(user__email="wa@example.com", purpose="phone")
        self.assertEqual(record.channel, "whatsapp")
        self.assertNotEqual(record.code_hash, wa_code())  # stored hashed

        user = User.objects.get(email="wa@example.com")
        self.assertFalse(user.is_verified)               # not before the phone code
        r = self.client.post(reverse("verify-phone-otp"),
                             {"email": "wa@example.com", "otp": wa_code()}, format="json")
        self.assertEqual(r.status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.is_verified and user.phone_verified)

    def test_default_channel_is_still_sms(self):
        self.register("default@example.com", "+447400123462")
        r = self.verify_email("default@example.com")
        self.assertEqual(r.data["phone_channel"], "sms")
        self.assertEqual(len(sms_outbox), 1)

    def test_resend_by_whatsapp_after_sms(self):
        self.register("switch@example.com", "+447400123463")
        self.verify_email("switch@example.com")
        old_sms = sms_code()
        OTPVerification.objects.filter(purpose="phone").update(
            created_at=timezone.now() - timedelta(seconds=120))
        r = self.client.post(reverse("resend-phone-otp"),
                             {"email": "switch@example.com", "channel": "whatsapp"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["phone_channel"], "whatsapp")
        # The SMS code was replaced; only the WhatsApp one works.
        bad = self.client.post(reverse("verify-phone-otp"),
                               {"email": "switch@example.com", "otp": old_sms}, format="json")
        self.assertEqual(bad.status_code, 400)
        ok = self.client.post(reverse("verify-phone-otp"),
                              {"email": "switch@example.com", "otp": wa_code()}, format="json")
        self.assertEqual(ok.status_code, 200)

    def test_resend_cooldown_applies_across_channels(self):
        self.register("cool@example.com", "+447400123464")
        self.verify_email("cool@example.com")
        r = self.client.post(reverse("resend-phone-otp"),
                             {"email": "cool@example.com", "channel": "whatsapp"}, format="json")
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.data["code"], "cooldown")
        self.assertGreater(r.data["retry_after"], 0)
        self.assertEqual(wa_outbox, [])

    def test_unknown_channel_is_rejected(self):
        self.register("bad@example.com", "+447400123465")
        r = self.verify_email("bad@example.com", phone_channel="carrier-pigeon")
        self.assertEqual(r.status_code, 400)
        self.assertFalse(User.objects.get(email="bad@example.com").email_verified)

    @override_settings(**WA_OFF)
    def test_whatsapp_disabled_is_reported_and_sms_still_works(self):
        self.register("nowa@example.com", "+447400123466")
        r = self.verify_email("nowa@example.com", phone_channel="whatsapp")
        self.assertEqual(r.status_code, 200)                     # e-mail step still done
        self.assertFalse(r.data["sms_sent"])
        self.assertEqual(r.data["sms_error"]["code"], "whatsapp_unavailable")
        self.assertIn("WhatsApp verification is not available", r.data["sms_error"]["detail"])
        self.assertEqual(wa_outbox, [])
        # No code was created, so SMS can be used straight away.
        r = self.client.post(reverse("resend-phone-otp"),
                             {"email": "nowa@example.com", "channel": "sms"}, format="json")
        self.assertEqual(r.status_code, 200)
        r = self.client.post(reverse("verify-phone-otp"),
                             {"email": "nowa@example.com", "otp": sms_code()}, format="json")
        self.assertEqual(r.status_code, 200)

    @override_settings(**WA_UNCONFIGURED)
    def test_whatsapp_enabled_without_credentials_is_unavailable(self):
        self.register("nocreds@example.com", "+447400123467")
        r = self.verify_email("nocreds@example.com", phone_channel="whatsapp")
        self.assertEqual(r.data["sms_error"]["code"], "whatsapp_unavailable")
        self.assertEqual(wa_outbox, [])

    def test_whatsapp_delivery_failure_burns_code(self):
        self.register("wafail@example.com", "+447400123468")
        with mock.patch("accounts.whatsapp.providers.LocMemWhatsAppProvider._send_otp",
                        side_effect=WhatsAppDeliveryError("meta said no")):
            r = self.verify_email("wafail@example.com", phone_channel="whatsapp")
        self.assertFalse(r.data["sms_sent"])
        self.assertEqual(r.data["sms_error"]["code"], "whatsapp_delivery_failed")
        self.assertFalse(OTPVerification.objects.filter(
            user__email="wafail@example.com", purpose="phone", is_verified=False).exists())

    def test_daily_cap_is_shared_by_both_channels(self):
        user = self.make_user("cap@example.com", "+447400123469", phone_verified=False,
                              is_verified=False)
        for i in range(5):
            OTPVerification.objects.create(
                user=user, purpose="phone" if i % 2 else "phone_login",
                channel="whatsapp" if i % 2 else "sms", target_phone=user.mobile,
                code_hash="x", expires_at=timezone.now(),
                is_verified=True,
            )
        OTPVerification.objects.update(created_at=timezone.now() - timedelta(minutes=5))
        r = self.client.post(reverse("resend-phone-otp"),
                             {"email": "cap@example.com", "channel": "whatsapp"}, format="json")
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.data["code"], "whatsapp_daily_limit")

    def test_duplicate_mobile_cannot_create_second_account(self):
        self.make_user("first@example.com", "+447400123470")
        r = self.register("second@example.com", "+44 7400-123470")   # same number, other format
        self.assertEqual(r.status_code, 200)                     # neutral
        self.assertFalse(User.objects.filter(email="second@example.com").exists())

    def test_phone_code_requires_verified_email_first(self):
        self.register("order@example.com", "+447400123471")
        r = self.client.post(reverse("resend-phone-otp"),
                             {"email": "order@example.com", "channel": "whatsapp"}, format="json")
        self.assertEqual(r.status_code, 200)                     # neutral, nothing sent
        self.assertEqual(wa_outbox, [])

    def test_otp_channels_endpoint(self):
        r = self.client.get(reverse("otp-channels"))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data, {"sms": True, "whatsapp": True})
        with override_settings(**WA_OFF):
            self.assertEqual(self.client.get(reverse("otp-channels")).data,
                             {"sms": True, "whatsapp": False})
        with override_settings(**WA_UNCONFIGURED):
            self.assertFalse(self.client.get(reverse("otp-channels")).data["whatsapp"])
        # Never leaks configuration values.
        with override_settings(WHATSAPP=META_CONFIG):
            body = self.client.get(reverse("otp-channels")).content.decode()
        self.assertNotIn("test-token-not-real", body)
        self.assertNotIn("1234567890", body)


# ======================================================================
# mobile sign-in
# ======================================================================

@override_settings(**SETTINGS)
class MobileLoginTests(PhoneOTPTestCase):
    def setUp(self):
        super().setUp()
        self.user = self.make_user()

    def test_sms_login_with_correct_code(self):
        r = self.request_login(channel="sms")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["channel"], "sms")
        self.assertEqual(sms_outbox[-1]["to"], "+447400123456")
        r = self.verify_login(sms_code())
        self.assertEqual(r.status_code, 200)
        self.assertIn("access", r.data)
        self.assertIn("refresh", r.data)
        self.assertEqual(r.data["user"]["email"], "owner@example.com")
        self.assertFalse(r.data["user"]["can_access_admin_panel"])
        self.assertTrue(LoginAttempt.objects.filter(user=self.user, successful=True).exists())
        # login alert e-mail, like e-mail/password sign-in
        self.assertTrue(any("sign-in" in m.subject.lower() or "login" in m.subject.lower()
                            for m in mail.outbox))

    def test_whatsapp_login_with_correct_code(self):
        r = self.request_login(channel="whatsapp")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["channel"], "whatsapp")
        self.assertEqual(sms_outbox, [])
        record = OTPVerification.objects.get(user=self.user, purpose="phone_login")
        self.assertEqual(record.channel, "whatsapp")
        r = self.verify_login(wa_code())
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["user"]["id"], self.user.pk)

    def test_national_format_with_country_finds_the_account(self):
        self.request_login(mobile="07400 123456", country="GB")
        r = self.verify_login(sms_code(), mobile="7400123456", country="GB")
        self.assertEqual(r.status_code, 200)

    def test_tokens_work_and_logout_revokes_them(self):
        self.request_login()
        tokens = self.verify_login(sms_code()).data
        authed = APIClient()
        authed.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
        self.assertEqual(authed.get(reverse("me")).status_code, 200)
        r = authed.post(reverse("logout"), {"refresh": tokens["refresh"]}, format="json")
        self.assertEqual(r.status_code, 205)
        r = self.client.post(reverse("token-refresh"), {"refresh": tokens["refresh"]},
                             format="json")
        self.assertEqual(r.status_code, 401)

    def test_incorrect_code(self):
        self.request_login()
        good = sms_code()
        wrong = "000000" if good != "000000" else "111111"
        r = self.verify_login(wrong)
        self.assertEqual(r.status_code, 400)
        self.assertNotIn("access", r.data)
        self.assertTrue(LoginAttempt.objects.filter(
            email="phone:+447400123456", successful=False).exists())

    def test_expired_code(self):
        self.request_login()
        OTPVerification.objects.filter(purpose="phone_login").update(
            expires_at=timezone.now() - timedelta(seconds=1))
        r = self.verify_login(sms_code())
        self.assertEqual(r.status_code, 400)

    def test_code_cannot_be_reused(self):
        self.request_login()
        code = sms_code()
        self.assertEqual(self.verify_login(code).status_code, 200)
        self.assertEqual(self.verify_login(code).status_code, 400)

    def test_attempt_limit(self):
        self.request_login()
        good = sms_code()
        wrong = "000000" if good != "000000" else "111111"
        statuses = [self.verify_login(wrong).status_code for _ in range(5)]
        self.assertEqual(statuses[-1], 429)
        # The real code is burned too - a new one must be requested.
        cache.clear()
        LoginAttempt.objects.all().delete()
        self.assertEqual(self.verify_login(good).status_code, 400)

    def test_lockout_per_number_and_ip(self):
        for _ in range(5):
            LoginAttempt.objects.create(email="phone:+447400123456", successful=False,
                                        ip="127.0.0.1")
        self.request_login()
        r = self.verify_login(sms_code())
        self.assertEqual(r.status_code, 429)
        self.assertIn("retry_after", r.data)

    def test_resend_cooldown(self):
        self.assertEqual(self.request_login().status_code, 200)
        r = self.request_login(channel="whatsapp")
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.data["code"], "cooldown")
        self.assertGreater(r.data["retry_after"], 0)
        self.assertEqual(len(sms_outbox), 1)
        self.assertEqual(wa_outbox, [])

    def test_cooldown_also_applies_to_unregistered_numbers(self):
        self.assertEqual(self.request_login(mobile="+447400999999").status_code, 200)
        self.assertEqual(self.request_login(mobile="+447400999999").status_code, 429)

    def test_unregistered_number_gets_identical_response(self):
        known = self.request_login(mobile="+447400123456")
        cache.clear()
        unknown = self.request_login(mobile="+447400999999")
        self.assertEqual(known.status_code, unknown.status_code)
        self.assertEqual(known.data, unknown.data)
        self.assertEqual(len(sms_outbox), 1)               # only the real account got a code

    def test_never_creates_an_account(self):
        before = User.objects.count()
        self.request_login(mobile="+447400999999")
        r = self.verify_login("123456", mobile="+447400999999")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["detail"], self.verify_login("654321").data["detail"])
        self.assertEqual(User.objects.count(), before)

    def test_unverified_accounts_cannot_sign_in_by_phone(self):
        cases = {
            "+447400123480": dict(phone_verified=False),       # number never proven
            "+447400123481": dict(is_verified=False),           # registration unfinished
            "+447400123482": dict(is_active=False),             # deactivated
        }
        for mobile, flags in cases.items():
            with self.subTest(**flags):
                cache.clear()
                self.make_user(f"u{mobile[-2:]}@example.com", mobile, **flags)
                sms_outbox.clear()
                r = self.request_login(mobile=mobile)
                self.assertEqual(r.status_code, 200)        # neutral
                self.assertEqual(sms_outbox, [])
                user = User.objects.get(mobile=mobile)
                code = issue_otp(user, purpose="phone_login", target_phone=mobile,
                                 enforce_cooldown=False)
                self.assertEqual(self.verify_login(code, mobile=mobile).status_code, 400)

    def test_verification_code_cannot_sign_in(self):
        code = issue_otp(self.user, purpose="phone", target_phone=self.user.mobile,
                         channel="sms")
        self.assertEqual(self.verify_login(code).status_code, 400)

    def test_code_for_a_previous_number_is_refused(self):
        self.request_login()
        code = sms_code()
        self.user.mobile = "+447400123499"
        self.user.save(update_fields=["mobile"])
        r = self.verify_login(code, mobile="+447400123499")
        self.assertEqual(r.status_code, 400)

    def test_invalid_number_is_a_400(self):
        r = self.request_login(mobile="12345", country="GB")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(sms_outbox, [])

    def test_daily_limit_stays_neutral(self):
        for _ in range(5):
            OTPVerification.objects.create(
                user=self.user, purpose="phone_login", channel="sms",
                target_phone=self.user.mobile, code_hash="x", expires_at=timezone.now(),
                is_verified=True,
            )
        OTPVerification.objects.update(created_at=timezone.now() - timedelta(minutes=5))
        r = self.request_login()
        self.assertEqual(r.status_code, 200)
        self.assertEqual(sms_outbox, [])

    @override_settings(**WA_OFF)
    def test_whatsapp_login_disabled_but_sms_login_works(self):
        r = self.request_login(channel="whatsapp")
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.data["code"], "whatsapp_unavailable")
        self.assertEqual(wa_outbox, [])
        self.assertFalse(OTPVerification.objects.exists())
        r = self.request_login(channel="sms")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.verify_login(sms_code()).status_code, 200)

    @override_settings(SMS={"PROVIDER": "disabled"})
    def test_sms_disabled_is_reported_for_login(self):
        r = self.request_login(channel="sms")
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.data["code"], "sms_unavailable")

    def test_delivery_failure_is_neutral_and_burns_the_code(self):
        with mock.patch("accounts.whatsapp.providers.LocMemWhatsAppProvider._send_otp",
                        side_effect=WhatsAppDeliveryError("meta said no")):
            r = self.request_login(channel="whatsapp")
        self.assertEqual(r.status_code, 200)
        self.assertIn("If this number belongs", r.data["detail"])
        self.assertFalse(OTPVerification.objects.filter(
            purpose="phone_login", is_verified=False).exists())

    def test_otp_values_are_never_logged(self):
        with self.assertLogs("homlyo.security", level="INFO") as logs:
            self.request_login()
            code = sms_code()
            self.verify_login(code)
        joined = "\n".join(logs.output)
        self.assertNotIn(code, joined)
        self.assertNotIn("+447400123456", joined)          # numbers are masked

    def test_request_endpoints_are_rate_limited(self):
        from .throttles import OTPResendRateThrottle, OTPVerifyRateThrottle

        with mock.patch.object(OTPResendRateThrottle, "get_rate", return_value="2/min"):
            codes = [self.request_login(mobile=f"+4474001235{i:02d}").status_code
                     for i in range(4)]
        self.assertIn(429, codes)
        cache.clear()
        with mock.patch.object(OTPVerifyRateThrottle, "get_rate", return_value="2/min"):
            codes = [self.verify_login("000000").status_code for _ in range(4)]
        self.assertIn(429, codes)


# ======================================================================
# admin + existing e-mail login
# ======================================================================

@override_settings(**SETTINGS)
class MobileLoginAdminTests(PhoneOTPTestCase):
    def test_admin_signs_in_by_phone_with_server_side_admin_flag(self):
        self.make_user("admin@example.com", "+447400123490", role="admin")
        self.request_login(mobile="+447400123490", channel="whatsapp")
        r = self.verify_login(wa_code(), mobile="+447400123490")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["user"]["can_access_admin_panel"])
        self.assertEqual(r.data["user"]["role"], "admin")

    def test_superuser_signs_in_by_phone(self):
        admin = User.objects.create_superuser(email="root@example.com", password=PASSWORD)
        admin.mobile, admin.phone_verified = "+447400123491", True
        admin.save()
        self.request_login(mobile="+447400123491")
        r = self.verify_login(sms_code(), mobile="+447400123491")
        self.assertTrue(r.data["user"]["can_access_admin_panel"])

    def test_role_sent_by_the_client_is_ignored(self):
        self.make_user("plain@example.com", "+447400123492")
        self.request_login(mobile="+447400123492", role="admin", is_superuser=True)
        r = self.verify_login(sms_code(), mobile="+447400123492", role="admin",
                              is_superuser=True, can_access_admin_panel=True)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["user"]["role"], "user")
        self.assertFalse(r.data["user"]["can_access_admin_panel"])
        self.assertFalse(User.objects.get(email="plain@example.com").is_superuser)

    def test_admin_api_access_follows_the_account_not_the_login_method(self):
        self.make_user("plain2@example.com", "+447400123493")
        self.request_login(mobile="+447400123493")
        tokens = self.verify_login(sms_code(), mobile="+447400123493").data
        authed = APIClient()
        authed.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
        self.assertEqual(authed.get("/api/admin/me/").status_code, 403)

    def test_email_password_login_is_unchanged(self):
        self.make_user("classic@example.com", "+447400123494")
        r = self.client.post(reverse("login"),
                             {"email": "classic@example.com", "password": PASSWORD},
                             format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(r.data), {"access", "refresh", "user"})
        self.assertEqual(sms_outbox, [])
        self.assertEqual(wa_outbox, [])
        r = self.client.post(reverse("login"),
                             {"email": "classic@example.com", "password": "wrong"},
                             format="json")
        self.assertEqual(r.status_code, 401)

    def test_email_registration_otp_is_unchanged(self):
        self.register("mailflow@example.com", "+447400123495")
        self.assertIsNotNone(email_code())
        self.assertEqual(sms_outbox, [])                 # no phone code before e-mail proof
        self.assertEqual(wa_outbox, [])


# ======================================================================
# Meta WhatsApp Cloud API provider (HTTP stubbed)
# ======================================================================

class MetaProviderTests(SimpleTestCase):
    def test_unavailable_without_credentials(self):
        for missing in ("ACCESS_TOKEN", "PHONE_NUMBER_ID", "OTP_TEMPLATE_NAME"):
            with self.subTest(missing=missing):
                config = {**META_CONFIG, missing: ""}
                provider = MetaCloudWhatsAppProvider(config)
                self.assertFalse(provider.available)
                with self.assertRaises(WhatsAppUnavailableError):
                    provider.send_otp("+447400123456", "123456")

    def test_disabled_flag_wins_over_credentials(self):
        with override_settings(WHATSAPP={**META_CONFIG, "ENABLED": False}):
            self.assertFalse(get_whatsapp_provider().available)

    def test_twilio_credentials_do_not_enable_whatsapp(self):
        with override_settings(
            WHATSAPP={"ENABLED": False},
            SMS={"PROVIDER": "twilio", "TWILIO_ACCOUNT_SID": "AC1", "TWILIO_AUTH_TOKEN": "t",
                 "TWILIO_FROM_NUMBER": "+15005550006"},
        ):
            self.assertFalse(get_whatsapp_provider().available)

    def test_sends_authentication_template(self):
        provider = MetaCloudWhatsAppProvider(META_CONFIG)
        with mock.patch.object(MetaCloudWhatsAppProvider, "_request",
                               return_value={"messages": [{"id": "wamid.ABC"}]}) as req:
            result = provider.send_otp("+447400123456", "482913")
        self.assertEqual(result.message_id, "wamid.ABC")
        self.assertFalse(result.simulated)
        url, payload = req.call_args.args
        self.assertEqual(url, "https://graph.facebook.com/v21.0/1234567890/messages")
        self.assertEqual(payload["to"], "447400123456")
        self.assertEqual(payload["type"], "template")
        template = payload["template"]
        self.assertEqual(template["name"], "homlyo_otp")
        self.assertEqual(template["language"], {"code": "en_US"})
        body, button = template["components"]
        self.assertEqual(body["parameters"], [{"type": "text", "text": "482913"}])
        self.assertEqual(button["sub_type"], "url")
        self.assertEqual(button["parameters"], [{"type": "text", "text": "482913"}])
        self.assertNotIn("test-token-not-real", str(payload))

    def test_template_without_button(self):
        provider = MetaCloudWhatsAppProvider({**META_CONFIG, "OTP_TEMPLATE_HAS_BUTTON": False})
        payload = provider.build_payload("+447400123456", "111222")
        self.assertEqual(len(payload["template"]["components"]), 1)

    def test_response_without_message_id_is_not_success(self):
        provider = MetaCloudWhatsAppProvider(META_CONFIG)
        with mock.patch.object(MetaCloudWhatsAppProvider, "_request", return_value={}):
            with self.assertRaises(WhatsAppDeliveryError):
                provider.send_otp("+447400123456", "123456")

    def test_api_error_raises_delivery_error(self):
        provider = MetaCloudWhatsAppProvider(META_CONFIG)
        with mock.patch.object(MetaCloudWhatsAppProvider, "_request",
                               side_effect=WhatsAppDeliveryError("HTTP 400 (error code 132001)")):
            with self.assertRaises(WhatsAppDeliveryError):
                provider.send_otp("+447400123456", "123456")

    def test_non_e164_destination_refused(self):
        with self.assertRaises(WhatsAppDeliveryError):
            MetaCloudWhatsAppProvider(META_CONFIG).send_otp("07400123456", "123456")

    def test_deploy_check_flags_missing_whatsapp_values(self):
        from .checks import check_sms_and_currency

        with override_settings(WHATSAPP={"ENABLED": True, "PROVIDER": "meta"}):
            ids = [i.id for i in check_sms_and_currency(None)]
        self.assertIn("homlyo.E102", ids)
        with override_settings(WHATSAPP=META_CONFIG):
            ids = [i.id for i in check_sms_and_currency(None)]
        self.assertNotIn("homlyo.E102", ids)
        with override_settings(WHATSAPP={"ENABLED": False}):
            ids = [i.id for i in check_sms_and_currency(None)]
        self.assertNotIn("homlyo.E102", ids)


class MigrationStateTests(TestCase):
    def test_no_missing_migrations(self):
        call_command("makemigrations", "--check", "--dry-run", verbosity=0)
