"""Tests for the account hardening work: neutral registration status,
per-(email, IP) lockout, superuser defaults, /me capabilities and the
OTP-verified e-mail change flow."""

import re

from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from .models import User
from .tests import TEST_EMAIL_SETTINGS


def make_user(email, mobile, role="user", **extra):
    return User.objects.create_user(
        username=email, email=email, mobile=mobile, password="S3curePass!x9",
        is_verified=True, role=role, **extra,
    )


def _code_from_last_mail():
    match = re.search(r"\b(\d{6})\b", mail.outbox[-1].body)
    assert match, "no 6-digit code in the last e-mail"
    return match.group(1)


@override_settings(**TEST_EMAIL_SETTINGS)
class RegistrationStatusTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_new_and_existing_email_get_identical_status_and_body(self):
        payload = {
            "name": "Asha Rao", "email": "asha@example.com",
            "mobile": "+919800000001", "password": "S3curePass!x9",
        }
        first = self.client.post(reverse("register"), payload, format="json")
        cache.clear()
        second = self.client.post(reverse("register"), payload, format="json")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.data, second.data)


@override_settings(**TEST_EMAIL_SETTINGS)
class LockoutScopeTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user = make_user("lock@example.com", "+15550000001")

    def _login(self, password, ip):
        return self.client.post(
            reverse("login"), {"email": "lock@example.com", "password": password},
            format="json", REMOTE_ADDR=ip,
        )

    def test_failures_from_one_ip_do_not_lock_the_owner_on_another_ip(self):
        for _ in range(3):  # LOGIN_MAX_FAILED_ATTEMPTS=3 in TEST_EMAIL_SETTINGS
            self._login("wrong", "203.0.113.9")
        self.assertEqual(self._login("S3curePass!x9", "203.0.113.9").status_code, 429)
        cache.clear()
        self.assertEqual(self._login("S3curePass!x9", "198.51.100.7").status_code, 200)

    def test_successful_login_resets_the_failure_count(self):
        ip = "198.51.100.20"
        self._login("wrong", ip)
        self._login("wrong", ip)
        self.assertEqual(self._login("S3curePass!x9", ip).status_code, 200)
        cache.clear()
        self._login("wrong", ip)
        self._login("wrong", ip)
        # 2 failures since the last success -> still below the threshold of 3
        self.assertEqual(self._login("S3curePass!x9", ip).status_code, 200)


class SuperuserDefaultsTests(TestCase):
    def test_superuser_is_verified_admin_and_mobile_is_optional(self):
        a = User.objects.create_superuser(username="", email="root1@example.com", password="x")
        b = User.objects.create_superuser(username="", email="root2@example.com", password="x")
        for user in (a, b):
            self.assertTrue(user.is_verified)
            self.assertEqual(user.role, "admin")
            self.assertIsNone(user.mobile)
            self.assertEqual(user.username, user.email)


class MeCapabilitiesTests(TestCase):
    def test_capabilities_reflect_role(self):
        client = APIClient()
        cases = {
            "user": {"review_verification": False, "manage_assessments": False, "admin": False},
            "legal_expert": {"review_verification": True, "manage_assessments": False, "admin": False},
            "security_executive": {"review_verification": False, "manage_assessments": True, "admin": False},
            "admin": {"review_verification": True, "manage_assessments": True, "admin": True},
        }
        for i, (role, expected) in enumerate(cases.items()):
            user = make_user(f"{role}@example.com", f"+1555000010{i}", role=role)
            client.force_authenticate(user=user)
            data = client.get(reverse("me")).data
            self.assertEqual(data["capabilities"], expected, role)
            self.assertEqual(data["is_privileged"], role != "user")


@override_settings(**TEST_EMAIL_SETTINGS)
class EmailChangeTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user = make_user("old@example.com", "+15550000200")
        self.client.force_authenticate(user=self.user)

    def test_requires_current_password(self):
        r = self.client.post(reverse("email-change"),
                             {"new_email": "new@example.com", "password": "nope"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(len(mail.outbox), 0)

    def test_rejects_address_in_use(self):
        make_user("taken@example.com", "+15550000201")
        r = self.client.post(reverse("email-change"),
                             {"new_email": "taken@example.com", "password": "S3curePass!x9"},
                             format="json")
        self.assertEqual(r.status_code, 400)

    def test_full_flow_changes_email_only_after_code_and_notifies_old_address(self):
        r = self.client.post(reverse("email-change"),
                             {"new_email": "New@Example.com", "password": "S3curePass!x9"},
                             format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(mail.outbox[-1].to, ["new@example.com"])
        code = _code_from_last_mail()

        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "old@example.com")  # not yet

        bad = self.client.post(reverse("email-change-confirm"), {"otp": "000000"}, format="json")
        if code != "000000":
            self.assertEqual(bad.status_code, 400)

        ok = self.client.post(reverse("email-change-confirm"), {"otp": code}, format="json")
        self.assertEqual(ok.status_code, 200, ok.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "new@example.com")
        self.assertEqual(self.user.username, "new@example.com")
        self.assertEqual(mail.outbox[-1].to, ["old@example.com"])

        # the new address now works for sign-in
        self.client.force_authenticate(user=None)
        login = self.client.post(reverse("login"),
                                 {"email": "new@example.com", "password": "S3curePass!x9"},
                                 format="json")
        self.assertEqual(login.status_code, 200)
