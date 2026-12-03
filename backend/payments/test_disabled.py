"""PAYMENT_PROVIDER=disabled - payments switched off (production-safe).

No credentials, no gateway, no sandbox: every payment operation answers 503
"Payments are temporarily unavailable." and nothing is written to the
payment tables. Existing mock/Razorpay behaviour is covered by tests.py,
test_integration.py and test_refunds.py.
"""

import hashlib
import hmac
import json
import os
import subprocess
import sys
import tempfile
from itertools import count
from pathlib import Path
from unittest import mock

from django.conf import settings
from django.core.checks import Warning as CheckWarning
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from memberships.models import MembershipCheckout, MembershipPlan
from properties.models import Property
from security.models import SecurityOrder, SecurityPlan

from . import services
from .checks import check_integrations
from .exceptions import PaymentsUnavailable
from .factory import ensure_payments_enabled, get_provider, payments_enabled, provider_is_mock
from .models import PaymentRefund, PaymentTransaction, WebhookEvent
from .providers.disabled import DisabledPaymentProvider
from .providers.mock import MockPaymentProvider

UNAVAILABLE = "Payments are temporarily unavailable."
MOCK_SECRET = "unit-test-secret"

EMAIL = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
DISABLED = {
    "PROVIDER": "disabled", "MODE": "disabled", "CURRENCY": "INR",
    "MOCK_SECRET": MOCK_SECRET,
    "RAZORPAY_KEY_ID": "", "RAZORPAY_KEY_SECRET": "", "RAZORPAY_WEBHOOK_SECRET": "",
}
MOCK = {**DISABLED, "PROVIDER": "mock", "MODE": "test"}

_n = count(1)


def make_user(email, role="user"):
    return User.objects.create_user(
        username=email, email=email, mobile=f"+1888{next(_n):07d}",
        password="S3curePass!x9", is_verified=True, email_verified=True, role=role,
    )


def no_mock_provider():
    """Fail the test if anything tries to build the mock provider."""
    return mock.patch.object(
        MockPaymentProvider, "__init__",
        side_effect=AssertionError("mock provider instantiated while payments are disabled"),
    )


# ======================================================================
# settings (real module import, production environment)
# ======================================================================

BACKEND_DIR = Path(settings.BASE_DIR)


def load_production_settings(**env_vars):
    """Import config.settings in a clean process with DJANGO_ENV=production.

    Only the given variables are set (plus what Python needs to start);
    HOMLYO_ENV_FILE points at an empty file so no local .env is read.
    Returns (returncode, stdout, stderr).
    """
    with tempfile.TemporaryDirectory() as tmp:
        empty_env_file = Path(tmp) / "empty.env"
        empty_env_file.write_text("")
        keep = ("PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE",
                "LANG", "LC_ALL", "PYTHONIOENCODING")
        env = {k: os.environ[k] for k in keep if k in os.environ}
        env.update({
            "DJANGO_ENV": "production",
            "DJANGO_SECRET_KEY": "test-only-not-a-real-secret-key-0123456789abcdef",
            "HOMLYO_ENV_FILE": str(empty_env_file),
            **env_vars,
        })
        code = (
            "import json, config.settings as s; "
            "p = s.PAYMENTS; "
            "print(json.dumps({'provider': p['PROVIDER'], 'mode': p['MODE'], "
            "'currency': p['CURRENCY'], 'has_razorpay_key': bool(p['RAZORPAY_KEY_ID'])}))"
        )
        proc = subprocess.run(
            [sys.executable, "-c", code], cwd=BACKEND_DIR, env=env,
            capture_output=True, text=True, timeout=120,
        )
    return proc.returncode, proc.stdout, proc.stderr


class ProductionSettingsTests(SimpleTestCase):
    def test_production_accepts_disabled_without_razorpay_credentials(self):
        rc, out, err = load_production_settings(
            PAYMENT_PROVIDER="disabled", PAYMENT_MODE="disabled",
        )
        self.assertEqual(rc, 0, err)
        self.assertEqual(json.loads(out.strip().splitlines()[-1]), {
            "provider": "disabled", "mode": "disabled", "currency": "INR",
            "has_razorpay_key": False,
        })

    def test_disabled_provider_always_reports_disabled_mode(self):
        rc, out, err = load_production_settings(PAYMENT_PROVIDER="disabled")
        self.assertEqual(rc, 0, err)
        self.assertEqual(json.loads(out.strip().splitlines()[-1])["mode"], "disabled")

    def test_production_still_rejects_the_mock_provider(self):
        rc, _, err = load_production_settings(PAYMENT_PROVIDER="mock", PAYMENT_MODE="test")
        self.assertNotEqual(rc, 0)
        self.assertIn("PAYMENT_PROVIDER=mock is not allowed with DJANGO_ENV=production", err)

    def test_production_still_rejects_mock_with_the_public_secret_even_if_allowed(self):
        rc, _, err = load_production_settings(
            PAYMENT_PROVIDER="mock", PAYMENT_ALLOW_MOCK_IN_PRODUCTION="True",
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("PAYMENT_MOCK_SECRET", err)

    def test_disabled_mode_with_a_real_provider_is_rejected(self):
        rc, _, err = load_production_settings(
            PAYMENT_PROVIDER="razorpay", PAYMENT_MODE="disabled",
        )
        self.assertNotEqual(rc, 0)
        self.assertIn("PAYMENT_MODE=disabled requires PAYMENT_PROVIDER=disabled", err)

    def test_unknown_provider_is_rejected(self):
        rc, _, err = load_production_settings(PAYMENT_PROVIDER="paypal")
        self.assertNotEqual(rc, 0)
        self.assertIn("Unknown PAYMENT_PROVIDER", err)

    def test_razorpay_configuration_is_unchanged(self):
        # Razorpay still loads as before (missing keys are reported by
        # `check --deploy`, homlyo.E001 - not at import time).
        rc, out, err = load_production_settings(PAYMENT_PROVIDER="razorpay", PAYMENT_MODE="live")
        self.assertEqual(rc, 0, err)
        self.assertEqual(json.loads(out.strip().splitlines()[-1])["provider"], "razorpay")


# ======================================================================
# factory / provider
# ======================================================================

@override_settings(PAYMENTS=DISABLED)
class DisabledProviderTests(SimpleTestCase):
    def test_factory_returns_the_disabled_provider_never_the_mock(self):
        with no_mock_provider():
            provider = get_provider()
        self.assertIsInstance(provider, DisabledPaymentProvider)
        self.assertNotIsInstance(provider, MockPaymentProvider)
        self.assertEqual(provider.name, "disabled")
        self.assertFalse(provider_is_mock())
        self.assertFalse(payments_enabled())
        with self.assertRaises(PaymentsUnavailable):
            ensure_payments_enabled()

    def test_every_provider_operation_refuses(self):
        provider = DisabledPaymentProvider(DISABLED)
        calls = [
            lambda: provider.create_order(amount=1, currency="INR", receipt="r"),
            lambda: provider.verify_payment(provider_order_id="o", provider_payment_id="p",
                                            signature="s"),
            lambda: provider.verify_webhook(body=b"{}", headers={}),
            lambda: provider.parse_webhook({}),
            lambda: provider.refund(provider_payment_id="p", amount=1),
            lambda: provider.sandbox_signature("o", "p"),
        ]
        for call in calls:
            with self.assertRaises(PaymentsUnavailable):
                call()
        self.assertEqual(provider.public_config(), {"enabled": False})
        self.assertEqual(PaymentsUnavailable.status_code, 503)
        self.assertEqual(str(PaymentsUnavailable.default_detail), UNAVAILABLE)

    def test_deploy_check_reports_disabled_payments(self):
        ids = {i.id for i in check_integrations(None) if isinstance(i, CheckWarning)}
        self.assertIn("homlyo.W008", ids)
        self.assertNotIn("homlyo.W001", ids)


@override_settings(PAYMENTS=MOCK)
class EnabledProvidersUnchangedTests(SimpleTestCase):
    def test_mock_still_builds_the_mock_provider(self):
        self.assertIsInstance(get_provider(), MockPaymentProvider)
        self.assertTrue(payments_enabled())
        ensure_payments_enabled()   # does not raise

    @override_settings(PAYMENTS={**MOCK, "PROVIDER": "razorpay", "MODE": "test",
                                 "RAZORPAY_KEY_ID": "rzp_test_x", "RAZORPAY_KEY_SECRET": "s",
                                 "RAZORPAY_WEBHOOK_SECRET": "w"})
    def test_razorpay_is_still_selected_and_enabled(self):
        self.assertEqual(get_provider().name, "razorpay")
        self.assertTrue(payments_enabled())


# ======================================================================
# API
# ======================================================================

@override_settings(PAYMENTS=DISABLED, **EMAIL)
class DisabledPaymentApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("payer-off@example.com")
        self.admin = make_user("admin-off@example.com", role="admin")
        self.plan = SecurityPlan.objects.create(
            name="Standard", plan_type="standard", description="d",
            price=1999, duration_months=3,
        )
        self.order = SecurityOrder.objects.create(
            user=self.user, property_id=1, plan=self.plan, order_id="SEC-OFF-1",
            amount=1999, status="payment_pending", payment_status="pending",
        )
        self.mplan = MembershipPlan.objects.create(name="Plus", price=499, covers_marketplace=True)
        self.checkout = MembershipCheckout.objects.create(
            user=self.user, plan=self.mplan, amount=499,
        )
        self.client.force_authenticate(user=self.user)

    def assert_unavailable(self, resp):
        self.assertEqual(resp.status_code, 503, getattr(resp, "data", resp))
        self.assertEqual(str(resp.data["detail"]), UNAVAILABLE)

    def assert_nothing_moved(self):
        self.assertFalse(PaymentTransaction.objects.exists())
        self.assertFalse(PaymentRefund.objects.exists())
        self.assertFalse(WebhookEvent.objects.exists())
        self.order.refresh_from_db()
        self.assertEqual((self.order.status, self.order.payment_status),
                         ("payment_pending", "pending"))
        self.checkout.refresh_from_db()
        self.assertNotEqual(self.checkout.status, "paid")

    def test_payment_config_reports_payments_disabled(self):
        with no_mock_provider():
            r = self.client.get("/api/payments/config/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data, {
            "provider": "disabled", "enabled": False, "mode": "disabled", "currency": "INR",
        })

    def test_initiate_returns_503(self):
        with no_mock_provider():
            self.assert_unavailable(
                self.client.post(f"/api/payments/orders/{self.order.order_id}/initiate/"))
            self.assert_unavailable(
                self.client.post(f"/api/memberships/checkout/{self.checkout.checkout_id}/initiate/"))
        self.assert_nothing_moved()

    def test_verify_cannot_capture(self):
        body = {"provider_payment_id": "pay_x", "signature": "anything"}
        with no_mock_provider():
            self.assert_unavailable(self.client.post(
                f"/api/payments/orders/{self.order.order_id}/verify/", body, format="json"))
            self.assert_unavailable(self.client.post(
                f"/api/memberships/checkout/{self.checkout.checkout_id}/verify/", body,
                format="json"))
        self.assert_nothing_moved()

    def test_verify_cannot_settle_an_existing_pending_transaction(self):
        PaymentTransaction.objects.create(
            order=self.order, user=self.user, provider="mock", mode="test",
            provider_order_id="mock_order_old", amount=1999, currency="INR", status="pending",
            idempotency_key="initiate:SEC-OFF-1:old",
        )
        with no_mock_provider():
            self.assert_unavailable(self.client.post(
                f"/api/payments/orders/{self.order.order_id}/verify/",
                {"provider_payment_id": "pay_x", "signature": "s"}, format="json"))
        self.assertFalse(PaymentTransaction.objects.filter(status="captured").exists())
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "pending")

    def test_sandbox_payment_endpoints_return_503(self):
        with no_mock_provider():
            for url in (
                f"/api/payments/orders/{self.order.order_id}/sandbox-pay/",
                f"/api/security/orders/{self.order.order_id}/payment/",
                f"/api/memberships/checkout/{self.checkout.checkout_id}/payment/",
            ):
                with self.subTest(url=url):
                    self.assert_unavailable(self.client.post(url, {}, format="json"))
        self.assert_nothing_moved()

    def test_no_new_security_order_or_membership_checkout(self):
        prop = Property.objects.create(
            owner=self.user, title="Villa", property_type="villa", purpose="sale",
            description="d", price=100, location="x", city="Pune", state="MH", area=1000,
        )
        with no_mock_provider():
            self.assert_unavailable(self.client.post(
                "/api/security/orders/", {"property_id": prop.id, "plan_id": self.plan.id},
                format="json"))
            self.assert_unavailable(self.client.post(
                "/api/memberships/checkout/", {"plan_id": self.mplan.id}, format="json"))
        self.assertEqual(SecurityOrder.objects.count(), 1)
        self.assertEqual(MembershipCheckout.objects.count(), 1)

    def test_refunds_cannot_be_processed(self):
        self.client.force_authenticate(user=self.admin)
        with no_mock_provider():
            self.assert_unavailable(self.client.post(
                "/api/payments/refunds/", {"reference": self.order.order_id}, format="json"))
            with self.assertRaises(PaymentsUnavailable):
                services.refund_payment(self.order, requested_by=self.admin)
        self.assertFalse(PaymentRefund.objects.exists())
        # The refund history stays readable for staff.
        self.assertEqual(self.client.get("/api/payments/refunds/").status_code, 200)

    def _signed_webhook(self, payload):
        body = json.dumps(payload).encode()
        sig = hmac.new(MOCK_SECRET.encode(), body, hashlib.sha256).hexdigest()
        anon = APIClient()
        return anon.generic("POST", "/api/payments/webhook/", body,
                            content_type="application/json", HTTP_X_HOMLYO_SIGNATURE=sig)

    def test_webhooks_cannot_settle_transactions(self):
        PaymentTransaction.objects.create(
            order=self.order, user=self.user, provider="mock", mode="test",
            provider_order_id="mock_order_wh", amount=1999, currency="INR", status="pending",
            idempotency_key="initiate:SEC-OFF-1:wh",
        )
        payload = {"id": "evt_off_1", "event": "payment.captured",
                   "order_id": self.order.order_id, "provider_order_id": "mock_order_wh",
                   "payment_id": "pay_wh_off"}
        with no_mock_provider():
            r = self._signed_webhook(payload)
            self.assert_unavailable(r)
            # Even a correctly signed mock webhook is refused.
            r = self._signed_webhook({**payload, "id": "evt_off_2"})
            self.assert_unavailable(r)
        self.assertFalse(WebhookEvent.objects.exists())
        self.assertFalse(PaymentTransaction.objects.filter(status="captured").exists())
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "pending")

    def test_cancelling_an_unpaid_order_still_works(self):
        r = self.client.post(f"/api/payments/orders/{self.order.order_id}/cancel/")
        self.assertEqual(r.status_code, 200, r.data)
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, "cancelled")

    def test_browsing_and_history_still_work(self):
        self.assertEqual(self.client.get("/api/security/plans/").status_code, 200)
        self.assertEqual(self.client.get("/api/memberships/plans/").status_code, 200)
        self.assertEqual(self.client.get("/api/security/orders/").status_code, 200)
        self.assertEqual(self.client.get("/api/payments/mine/").status_code, 200)


@override_settings(PAYMENTS=MOCK, **EMAIL)
class MockConfigTests(TestCase):
    def test_mock_config_reports_enabled(self):
        client = APIClient()
        client.force_authenticate(user=make_user("cfg@example.com"))
        r = client.get("/api/payments/config/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data["provider"], r.data["enabled"], r.data["mode"],
                          r.data["currency"]), ("mock", True, "test", "INR"))
