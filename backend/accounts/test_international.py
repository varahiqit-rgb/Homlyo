"""International registration: phone validation, E.164, email + SMS OTP."""

import re
from datetime import timedelta
from unittest import mock

from django.apps import apps as django_apps
from django.core import mail
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from .models import OTPVerification, User
from .phone import PhoneValidationError, mask_phone, normalize_phone, try_normalize_legacy
from .sms import outbox
from .sms.base import SMSDeliveryError
from .sms.providers import TwilioSMSProvider

SETTINGS = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    OTP_RESEND_COOLDOWN_SECONDS=60,
    OTP_MAX_ATTEMPTS=5,
)
PASSWORD = "S3curePass!x9"


def email_code():
    for m in reversed(mail.outbox):
        found = re.search(r"Verification code:\s*(\d{6})", m.body)
        if found:
            return found.group(1)
    return None


def sms_code():
    return re.search(r"\b(\d{6})\b", outbox[-1]["body"]).group(1)


# ======================================================================
# phone normalisation
# ======================================================================

class PhoneNormalizationTests(SimpleTestCase):
    def test_indian_numbers_in_every_common_format(self):
        for raw in ("9876543210", "098765 43210", "+91 98765-43210", "+919876543210",
                    "0091 9876543210"):
            with self.subTest(raw=raw):
                n = normalize_phone(raw, "IN")
                self.assertEqual(n.e164, "+919876543210")
                self.assertEqual(n.region, "IN")

    def test_default_region_is_india_when_no_country_is_sent(self):
        self.assertEqual(normalize_phone("9876543210").e164, "+919876543210")

    def test_international_numbers_are_not_assumed_to_be_ten_digits(self):
        cases = {
            ("7400 123456", "GB"): "+447400123456",       # 10 national digits
            ("+1 201-555-0123", "IN"): "+12015550123",    # "+" wins over country
            ("050 123 4567", "AE"): "+971501234567",
            ("0412 345 678", "AU"): "+61412345678",       # 9 national digits
            ("8123 4567", "SG"): "+6581234567",           # 8 digits
            ("0151 23456789", "DE"): "+4915123456789",    # 11 digits
        }
        for (raw, region), expected in cases.items():
            with self.subTest(raw=raw, region=region):
                self.assertEqual(normalize_phone(raw, region).e164, expected)

    def test_invalid_numbers_are_rejected(self):
        for raw, region in (("12345", "IN"), ("98765432101234", "IN"), ("call me", "IN"),
                            ("+15551230000", "US"), ("", "IN")):
            with self.subTest(raw=raw):
                with self.assertRaises(PhoneValidationError):
                    normalize_phone(raw, region)

    def test_unknown_country_is_rejected(self):
        with self.assertRaises(PhoneValidationError):
            normalize_phone("9876543210", "ZZ")

    def test_numbers_that_cannot_receive_sms_are_rejected(self):
        # Premium-rate / toll-free ranges are an SMS toll-fraud vector.
        for raw in ("+19005550123", "+18005550123"):
            with self.subTest(raw=raw):
                with self.assertRaises(PhoneValidationError):
                    normalize_phone(raw)

    def test_legacy_normalisation_never_guesses_invalid_values(self):
        self.assertEqual(try_normalize_legacy("9876543210").e164, "+919876543210")
        self.assertIsNone(try_normalize_legacy("+100000000001"))
        self.assertIsNone(try_normalize_legacy("garbage"))

    def test_mask_phone(self):
        self.assertEqual(mask_phone("+919876543210"), "+91******3210")
        self.assertNotIn("98765", mask_phone("+919876543210"))


# ======================================================================
# registration API
# ======================================================================

# Phone OTP switched on: these cover the e-mail + SMS registration flow kept
# for when a real SMS provider is configured.
@override_settings(**SETTINGS)
@override_settings(REGISTRATION_REQUIRE_PHONE_VERIFICATION=True)
class InternationalRegistrationTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox.clear()
        outbox.clear()
        self.client = APIClient()

    def register(self, email, mobile, country=None):
        data = {"name": "Test User", "email": email, "mobile": mobile, "password": PASSWORD}
        if country is not None:
            data["country"] = country
        return self.client.post(reverse("register"), data, format="json")

    def test_uk_user_registers_with_national_number_and_country(self):
        r = self.register("uk@example.com", "07400 123456", "GB")
        self.assertEqual(r.status_code, 200, r.data)
        user = User.objects.get(email="uk@example.com")
        self.assertEqual(user.mobile, "+447400123456")
        self.assertEqual(user.phone_country, "GB")
        self.assertFalse(user.is_verified)
        self.assertFalse(user.email_verified)
        self.assertFalse(user.phone_verified)
        # Only the e-mail code is sent at registration - no SMS yet.
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(outbox, [])

    def test_indian_registration_without_country_still_works(self):
        r = self.register("in@example.com", "9876543210")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(User.objects.get(email="in@example.com").mobile, "+919876543210")

    def test_invalid_number_for_selected_country_is_a_400(self):
        r = self.register("bad@example.com", "12345", "GB")
        self.assertEqual(r.status_code, 400)
        self.assertIn("mobile", r.data.get("errors", r.data))
        self.assertFalse(User.objects.filter(email="bad@example.com").exists())

    def test_duplicate_phone_detected_across_formats(self):
        self.register("first@example.com", "+44 7400 123456")
        r = self.register("second@example.com", "07400123456", "GB")
        # Neutral response (no enumeration) but no second account.
        self.assertEqual(r.status_code, 200)
        self.assertFalse(User.objects.filter(email="second@example.com").exists())
        self.assertEqual(User.objects.filter(mobile="+447400123456").count(), 1)

    @override_settings(SMS_BLOCKED_COUNTRIES=["NG"])
    def test_blocked_sms_country_cannot_register(self):
        r = self.register("ng@example.com", "0803 123 4567", "NG")
        self.assertEqual(r.status_code, 400)
        self.assertFalse(User.objects.filter(email="ng@example.com").exists())

    def test_full_flow_requires_email_then_phone(self):
        self.register("aus@example.com", "0412 345 678", "AU")
        login = {"email": "aus@example.com", "password": PASSWORD}

        r = self.client.post(reverse("login"), login, format="json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data["verification"]["pending"], ["email", "phone"])

        r = self.client.post(reverse("verify-otp"),
                             {"email": "aus@example.com", "otp": email_code()}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["next"], "phone")
        self.assertTrue(r.data["sms_sent"])
        self.assertTrue(r.data["sms_simulated"])       # locmem in tests
        self.assertEqual(outbox[-1]["to"], "+61412345678")

        r = self.client.post(reverse("login"), login, format="json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data["verification"]["pending"], ["phone"])

        # wrong SMS code -> generic error, still unverified
        r = self.client.post(reverse("verify-phone-otp"),
                             {"email": "aus@example.com", "otp": "000000"}, format="json")
        self.assertEqual(r.status_code, 400)

        r = self.client.post(reverse("verify-phone-otp"),
                             {"email": "aus@example.com", "otp": sms_code()}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        user = User.objects.get(email="aus@example.com")
        self.assertTrue(user.email_verified and user.phone_verified and user.is_verified)
        self.assertIsNotNone(user.phone_verified_at)

        r = self.client.post(reverse("login"), login, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["user"]["phone_verified"])
        self.assertEqual(r.data["user"]["phone_country"], "AU")

    def test_phone_code_cannot_be_used_before_email_is_verified(self):
        self.register("early@example.com", "+12015550133")
        user = User.objects.get(email="early@example.com")
        from .otp import issue_otp

        code = issue_otp(user, purpose=OTPVerification.PURPOSE_PHONE, target_phone=user.mobile)
        r = self.client.post(reverse("verify-phone-otp"),
                             {"email": "early@example.com", "otp": code}, format="json")
        self.assertEqual(r.status_code, 400)
        user.refresh_from_db()
        self.assertFalse(user.phone_verified)

    def test_resend_phone_otp_requires_verified_email_and_respects_cooldown(self):
        self.register("re@example.com", "+971501234567")
        r = self.client.post(reverse("resend-phone-otp"), {"email": "re@example.com"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(outbox, [])          # e-mail not verified yet: nothing sent

        self.client.post(reverse("verify-otp"),
                         {"email": "re@example.com", "otp": email_code()}, format="json")
        self.assertEqual(len(outbox), 1)
        r = self.client.post(reverse("resend-phone-otp"), {"email": "re@example.com"}, format="json")
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.data["code"], "cooldown")

        OTPVerification.objects.filter(purpose="phone").update(
            created_at=timezone.now() - timedelta(minutes=5))
        r = self.client.post(reverse("resend-phone-otp"), {"email": "re@example.com"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(outbox), 2)

    @override_settings(SMS_MAX_PER_NUMBER_PER_DAY=2)
    def test_daily_sms_cap_per_number(self):
        self.register("cap@example.com", "+12015550144")
        self.client.post(reverse("verify-otp"),
                         {"email": "cap@example.com", "otp": email_code()}, format="json")
        OTPVerification.objects.filter(purpose="phone").update(
            created_at=timezone.now() - timedelta(minutes=5))
        self.assertEqual(self.client.post(reverse("resend-phone-otp"),
                                          {"email": "cap@example.com"}, format="json").status_code, 200)
        OTPVerification.objects.filter(purpose="phone").update(
            created_at=timezone.now() - timedelta(minutes=5))
        r = self.client.post(reverse("resend-phone-otp"), {"email": "cap@example.com"}, format="json")
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.data["code"], "sms_daily_limit")
        self.assertEqual(len(outbox), 2)

    def test_phone_otp_attempt_limit(self):
        self.register("lim@example.com", "+12015550155")
        self.client.post(reverse("verify-otp"),
                         {"email": "lim@example.com", "otp": email_code()}, format="json")
        real = sms_code()
        statuses = [
            self.client.post(reverse("verify-phone-otp"),
                             {"email": "lim@example.com", "otp": "000000"}, format="json").status_code
            for _ in range(5)
        ]
        self.assertEqual(statuses[-1], 429)
        r = self.client.post(reverse("verify-phone-otp"),
                             {"email": "lim@example.com", "otp": real}, format="json")
        self.assertEqual(r.status_code, 400)       # code burned after max attempts
        self.assertFalse(User.objects.get(email="lim@example.com").phone_verified)

    def test_sms_disabled_is_reported_honestly(self):
        self.register("off@example.com", "+447400123457")
        with override_settings(SMS={"PROVIDER": "disabled"}):
            r = self.client.post(reverse("verify-otp"),
                                 {"email": "off@example.com", "otp": email_code()}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["sms_sent"])
        self.assertEqual(r.data["sms_error"]["code"], "sms_unavailable")
        self.assertEqual(outbox, [])
        user = User.objects.get(email="off@example.com")
        self.assertTrue(user.email_verified)
        self.assertFalse(user.is_verified)
        # no usable phone code was created
        self.assertFalse(OTPVerification.objects.filter(user=user, purpose="phone").exists())

    def test_provider_failure_burns_code_and_reports_failure(self):
        self.register("fail@example.com", "+447400123458")
        with mock.patch("accounts.sms.providers.LocMemSMSProvider._send",
                        side_effect=SMSDeliveryError("boom")):
            r = self.client.post(reverse("verify-otp"),
                                 {"email": "fail@example.com", "otp": email_code()}, format="json")
        self.assertFalse(r.data["sms_sent"])
        self.assertEqual(r.data["sms_error"]["code"], "sms_delivery_failed")
        self.assertFalse(OTPVerification.objects.filter(
            user__email="fail@example.com", purpose="phone", is_verified=False).exists())


# ======================================================================
# existing users
# ======================================================================

@override_settings(**SETTINGS)
class ExistingUserCompatibilityTests(TestCase):
    def setUp(self):
        cache.clear()
        outbox.clear()
        self.client = APIClient()

    def test_legacy_verified_user_without_phone_verification_can_still_log_in(self):
        User.objects.create_user(
            username="old@example.com", email="old@example.com", mobile="+919812345678",
            password=PASSWORD, is_verified=True, email_verified=True, phone_verified=False,
        )
        r = self.client.post(reverse("login"),
                             {"email": "old@example.com", "password": PASSWORD}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["user"]["phone_verified"])
        self.assertTrue(r.data["user"]["is_verified"])

    def test_data_migration_backfills_without_losing_anything(self):
        from importlib import import_module

        forwards = import_module("accounts.migrations.0006_backfill_verification_and_e164").forwards
        a = User.objects.create_user(username="a@x.com", email="a@x.com", mobile="9876500001",
                                     password=PASSWORD, is_verified=True)
        b = User.objects.create_user(username="b@x.com", email="b@x.com", mobile="+100000000001",
                                     password=PASSWORD, is_verified=False)
        c = User.objects.create_user(username="c@x.com", email="c@x.com", mobile="+919876500002",
                                     password=PASSWORD, is_verified=True)
        # "09876500002" normalises to c's number -> must be left untouched
        d = User.objects.create_user(username="d@x.com", email="d@x.com", mobile="09876500002",
                                     password=PASSWORD, is_verified=True)
        User.objects.update(email_verified=False)
        forwards(django_apps, None)
        for u in (a, b, c, d):
            u.refresh_from_db()
        self.assertEqual((a.mobile, a.phone_country, a.email_verified), ("+919876500001", "IN", True))
        self.assertEqual((b.mobile, b.email_verified), ("+100000000001", False))   # invalid kept
        self.assertEqual(d.mobile, "09876500002")                                  # collision kept
        self.assertTrue(a.is_verified and c.is_verified and d.is_verified)
        self.assertFalse(a.phone_verified)
        self.assertEqual(User.objects.count(), 4)


# ======================================================================
# signed-in phone verify / change
# ======================================================================

@override_settings(**SETTINGS)
class PhoneChangeTests(TestCase):
    def setUp(self):
        cache.clear()
        outbox.clear()
        mail.outbox.clear()
        self.user = User.objects.create_user(
            username="p@example.com", email="p@example.com", mobile="+919812300000",
            password=PASSWORD, is_verified=True, email_verified=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_verify_existing_number_without_password(self):
        r = self.client.post(reverse("phone-change"), {"mobile": "+919812300000"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        r = self.client.post(reverse("phone-change-confirm"), {"otp": sms_code()}, format="json")
        self.assertEqual(r.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.phone_verified)
        self.assertEqual(self.user.mobile, "+919812300000")

    def test_new_number_needs_password_and_only_applies_after_confirmation(self):
        r = self.client.post(reverse("phone-change"),
                             {"mobile": "07400 123459", "country": "GB"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post(reverse("phone-change"),
                             {"mobile": "07400 123459", "country": "GB", "password": PASSWORD},
                             format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(outbox[-1]["to"], "+447400123459")
        self.user.refresh_from_db()
        self.assertEqual(self.user.mobile, "+919812300000")       # not changed yet
        r = self.client.post(reverse("phone-change-confirm"), {"otp": sms_code()}, format="json")
        self.assertEqual(r.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual((self.user.mobile, self.user.phone_country), ("+447400123459", "GB"))
        self.assertTrue(any("profile" in m.subject.lower() for m in mail.outbox))

    def test_number_owned_by_someone_else_is_refused(self):
        User.objects.create_user(username="o@example.com", email="o@example.com",
                                 mobile="+12015550166", password=PASSWORD)
        r = self.client.post(reverse("phone-change"),
                             {"mobile": "+1 201 555 0166", "password": PASSWORD}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(outbox, [])

    def test_timezone_preference_is_validated_and_used_in_login_alert(self):
        r = self.client.patch("/api/dashboard/profile/", {"timezone": "Mars/Base"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.patch("/api/dashboard/profile/", {"timezone": "Europe/London"}, format="json")
        self.assertEqual(r.status_code, 200)
        mail.outbox.clear()
        APIClient().post(reverse("login"),
                         {"email": "p@example.com", "password": PASSWORD}, format="json")
        alert = [m for m in mail.outbox if "sign-in" in m.subject.lower()][-1]
        self.assertIn("Europe/London", alert.body)


# ======================================================================
# providers
# ======================================================================

class SMSProviderTests(SimpleTestCase):
    def test_twilio_unavailable_without_credentials(self):
        self.assertFalse(TwilioSMSProvider({}).available)

    def test_twilio_sends_through_messaging_service(self):
        provider = TwilioSMSProvider({
            "TWILIO_ACCOUNT_SID": "AC123", "TWILIO_AUTH_TOKEN": "tok",
            "TWILIO_MESSAGING_SERVICE_SID": "MG123",
        })
        with mock.patch.object(TwilioSMSProvider, "_request",
                               return_value={"sid": "SM1", "status": "queued"}) as req:
            result = provider.send_sms("+447400123456", "hello")
        url, payload = req.call_args.args
        self.assertIn("/Accounts/AC123/Messages.json", url)
        self.assertEqual(payload, {"To": "+447400123456", "Body": "hello",
                                   "MessagingServiceSid": "MG123"})
        self.assertEqual(result.message_id, "SM1")
        self.assertFalse(result.simulated)

    def test_twilio_failed_status_raises(self):
        provider = TwilioSMSProvider({"TWILIO_ACCOUNT_SID": "AC1", "TWILIO_AUTH_TOKEN": "t",
                                      "TWILIO_FROM_NUMBER": "+15005550006"})
        with mock.patch.object(TwilioSMSProvider, "_request", return_value={"status": "failed"}):
            with self.assertRaises(SMSDeliveryError):
                provider.send_sms("+447400123456", "x")

    def test_non_e164_destination_refused(self):
        provider = TwilioSMSProvider({"TWILIO_ACCOUNT_SID": "AC1", "TWILIO_AUTH_TOKEN": "t",
                                      "TWILIO_FROM_NUMBER": "+15005550006"})
        with self.assertRaises(SMSDeliveryError):
            provider.send_sms("9876543210", "x")

    def test_deploy_check_flags_missing_twilio_values(self):
        from .checks import check_sms_and_currency

        with self.settings(SMS={"PROVIDER": "twilio"}):
            ids = {i.id for i in check_sms_and_currency(None)}
        self.assertIn("homlyo.E101", ids)
        with self.settings(SMS={"PROVIDER": "disabled"}):
            ids = {i.id for i in check_sms_and_currency(None)}
        self.assertIn("homlyo.W101", ids)

    def test_deploy_check_flags_sqlite_and_ignored_database_url(self):
        from unittest import mock

        from .checks import check_database_engine

        sqlite = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": "x"}}
        postgres = {"default": {"ENGINE": "django.db.backends.postgresql", "NAME": "x"}}
        with self.settings(DATABASES=sqlite), mock.patch.dict("os.environ", {"DATABASE_URL": "mysql://u:p@h/db"}):
            ids = {i.id for i in check_database_engine(None)}
        self.assertEqual(ids, {"homlyo.W104", "homlyo.W105"})
        with self.settings(DATABASES=postgres), mock.patch.dict("os.environ", {"DATABASE_URL": "postgres://u:p@h/db"}):
            self.assertEqual(check_database_engine(None), [])
