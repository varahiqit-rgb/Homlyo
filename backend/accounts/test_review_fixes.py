"""Regression tests for the 2026-10-12 code-review findings."""

from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.test import RequestFactory, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from .middleware import get_client_ip
from .models import OTPVerification, User
from .otp import consume_password_reset_token, issue_otp, issue_password_reset_token, verify_otp
from .tests import TEST_EMAIL_SETTINGS


class ClientIpTests(TestCase):
    def _ip(self, xff, **settings_kw):
        request = RequestFactory().get("/", HTTP_X_FORWARDED_FOR=xff, REMOTE_ADDR="10.0.0.1")
        with override_settings(SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
                               **settings_kw):
            return get_client_ip(request)

    def test_client_supplied_left_entries_are_ignored(self):
        # client forged "1.2.3.4"; our single proxy appended the real address
        self.assertEqual(self._ip("1.2.3.4, 203.0.113.7"), "203.0.113.7")

    def test_two_trusted_proxies(self):
        self.assertEqual(self._ip("1.2.3.4, 203.0.113.7, 172.16.0.2", TRUSTED_PROXY_COUNT=2),
                         "203.0.113.7")

    def test_header_ignored_without_proxy_setting(self):
        request = RequestFactory().get("/", HTTP_X_FORWARDED_FOR="1.2.3.4", REMOTE_ADDR="10.0.0.1")
        self.assertEqual(get_client_ip(request), "10.0.0.1")


@override_settings(**TEST_EMAIL_SETTINGS)
class LoginIdentifierTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_account_whose_username_differs_from_email_can_sign_in(self):
        User.objects.create_user(username="homlyo", email="Boss@Example.com", mobile="+15559990001",
                                 password="S3curePass!x9", is_verified=True)
        r = APIClient().post(reverse("login"),
                             {"email": "boss@example.com", "password": "S3curePass!x9"},
                             format="json")
        self.assertEqual(r.status_code, 200, r.data)

    def test_superuser_username_mirrors_email(self):
        u = User.objects.create_superuser(username="admin", email="Root@Example.com", password="x")
        self.assertEqual(u.username, "root@example.com")


@override_settings(OTP_MAX_ATTEMPTS=3)
class OtpAndTokenRaceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="r@example.com", email="r@example.com",
                                             mobile="+15559990002", password="x")

    def test_attempt_budget_cannot_be_exceeded_by_a_stale_reader(self):
        issue_otp(self.user)
        # simulate parallel requests that already used the whole budget
        OTPVerification.objects.filter(user=self.user).update(attempts=3)
        ok, reason = verify_otp(self.user, "000000")
        self.assertFalse(ok)
        self.assertEqual(reason, "too_many_attempts")

    def test_correct_code_is_single_use(self):
        code = issue_otp(self.user)
        self.assertTrue(verify_otp(self.user, code)[0])
        self.assertFalse(verify_otp(self.user, code)[0])

    def test_reset_token_can_only_be_consumed_once(self):
        raw = issue_password_reset_token(self.user)
        self.assertIsNotNone(consume_password_reset_token(raw))
        self.assertIsNone(consume_password_reset_token(raw))


class ReminderSweepRaceTests(TestCase):
    def test_sweep_never_overwrites_a_paid_checkout(self):
        from memberships import services as membership_services
        from memberships.models import MembershipCheckout, MembershipPlan

        user = User.objects.create_user(username="m@example.com", email="m@example.com",
                                        mobile="+15559990003", password="x")
        plan = MembershipPlan.objects.create(name="P", price=1, covers_marketplace=True)
        checkout = MembershipCheckout.objects.create(user=user, plan=plan, amount=1)
        MembershipCheckout.objects.filter(pk=checkout.pk).update(
            created_at=timezone.now() - timedelta(days=8))

        # Interleave: the sweep snapshots the open checkouts, THEN the
        # payment commits "paid", THEN the sweep writes.
        manager = MembershipCheckout.objects
        original_filter = manager.filter
        calls = {"n": 0}

        class Snapshot(list):
            def select_related(self, *args):
                return self

        def racing_filter(*args, **kwargs):
            calls["n"] += 1
            qs = original_filter(*args, **kwargs)
            if calls["n"] == 1:
                stale = Snapshot(qs.select_related("plan", "user"))
                original_filter(pk=checkout.pk).update(status="paid")
                return stale
            return qs

        with mock.patch.object(manager, "filter", side_effect=racing_filter):
            result = membership_services.run_reminder_sweep()

        checkout.refresh_from_db()
        self.assertEqual(checkout.status, "paid")
        self.assertEqual(result["expired"], 0)
