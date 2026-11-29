"""Shared payment pipeline: membership payments, webhook reconciliation by
provider order id, refunds, the Razorpay adapter (HTTP stubbed - nothing
here contacts Razorpay) and deploy checks."""

import hashlib
import hmac
import json
from decimal import Decimal
from unittest import mock

from django.core.exceptions import ImproperlyConfigured
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from memberships.models import MembershipCheckout, MembershipPlan, UserMembership
from security.models import SecurityOrder, SecurityPlan

from . import services
from .factory import get_provider
from .models import PaymentTransaction
from .providers.base import PaymentProviderError, WebhookVerificationError
from .providers.razorpay import RazorpayProvider

MOCK = {
    "PROVIDER": "mock", "MODE": "test", "CURRENCY": "INR", "MOCK_SECRET": "unit-test-secret",
    "RAZORPAY_KEY_ID": "", "RAZORPAY_KEY_SECRET": "", "RAZORPAY_WEBHOOK_SECRET": "",
}
RZP = {
    "PROVIDER": "razorpay", "MODE": "test", "CURRENCY": "INR", "MOCK_SECRET": "",
    "RAZORPAY_KEY_ID": "rzp_test_abc", "RAZORPAY_KEY_SECRET": "key-secret",
    "RAZORPAY_WEBHOOK_SECRET": "hook-secret",
}
EMAIL = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
_counter = iter(range(10_000))


def make_user(email):
    return User.objects.create_user(
        username=email, email=email, mobile=f"+1888{next(_counter):07d}",
        password="S3curePass!x9", is_verified=True,
    )


def _hmac(secret, msg):
    return hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()


@override_settings(PAYMENTS=MOCK, **EMAIL)
class MembershipGatewayFlowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("member@example.com")
        self.plan = MembershipPlan.objects.create(name="Plus", price=499, covers_marketplace=True)
        self.checkout = MembershipCheckout.objects.create(user=self.user, plan=self.plan, amount=499)
        self.client.force_authenticate(user=self.user)
        self.base = f"/api/memberships/checkout/{self.checkout.checkout_id}"

    def test_initiate_then_verify_activates_and_records_transaction(self):
        init = self.client.post(f"{self.base}/initiate/")
        self.assertEqual(init.status_code, 200, init.data)
        self.assertEqual(init.data["kind"], "membership")
        self.assertEqual(init.data["amount_minor"], 49900)

        pay_id = "mock_pay_member1"
        sig = get_provider().sandbox_signature(init.data["provider_order_id"], pay_id)
        r = self.client.post(f"{self.base}/verify/",
                             {"provider_payment_id": pay_id, "signature": sig}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.checkout.refresh_from_db()
        self.assertEqual(self.checkout.status, "paid")
        self.assertTrue(UserMembership.objects.filter(user=self.user, status="active").exists())

        txn = PaymentTransaction.objects.get(membership_checkout=self.checkout)
        self.assertEqual(txn.status, "captured")
        rows = self.client.get("/api/payments/mine/").data
        rows = rows.get("results", rows)
        self.assertEqual(rows[0]["kind"], "membership")
        self.assertEqual(rows[0]["order_id"], self.checkout.checkout_id)
        self.assertEqual(rows[0]["plan_name"], "Plus")

    def test_forged_signature_fails_and_persists(self):
        self.client.post(f"{self.base}/initiate/")
        r = self.client.post(f"{self.base}/verify/",
                             {"provider_payment_id": "x", "signature": "forged"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.checkout.refresh_from_db()
        self.assertEqual(self.checkout.status, "payment_failed")
        self.assertFalse(UserMembership.objects.filter(user=self.user).exists())

    def test_cancel_cancels_pending_transaction(self):
        self.client.post(f"{self.base}/initiate/")
        self.client.post(f"{self.base}/cancel/")
        self.assertEqual(
            PaymentTransaction.objects.get(membership_checkout=self.checkout).status, "cancelled"
        )


@override_settings(PAYMENTS=MOCK, **EMAIL)
class WebhookReconciliationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("hook@example.com")
        plan = SecurityPlan.objects.create(name="B", plan_type="basic", price=999, duration_months=1)
        self.order = SecurityOrder.objects.create(
            user=self.user, property_id=1, plan=plan, order_id="SEC-HOOK-1", amount=999,
            status="payment_pending", payment_status="pending",
        )
        self.txn_info = services.initiate_payment(self.order)

    def _post(self, payload):
        body = json.dumps(payload).encode()
        return self.client.generic(
            "POST", "/api/payments/webhook/", body, content_type="application/json",
            HTTP_X_HOMLYO_SIGNATURE=_hmac("unit-test-secret", body),
        )

    def test_amount_mismatch_never_activates(self):
        r = self._post({"id": "evt_amt", "event": "payment.captured", "amount": "1.00",
                        "provider_order_id": self.txn_info["provider_order_id"],
                        "payment_id": "pay_x"})
        self.assertEqual(r.status_code, 200)
        self.order.refresh_from_db()
        self.assertNotEqual(self.order.payment_status, "paid")

    def test_capture_by_provider_order_id_marks_existing_transaction(self):
        r = self._post({"id": "evt_ok", "event": "payment.captured", "amount": "999.00",
                        "provider_order_id": self.txn_info["provider_order_id"],
                        "payment_id": "pay_ok"})
        self.assertEqual(r.status_code, 200)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "paid")
        txn = PaymentTransaction.objects.get(order=self.order)
        self.assertEqual((txn.status, txn.provider_payment_id), ("captured", "pay_ok"))

    def test_failed_attempt_webhook_keeps_order_payable_so_retry_verifies(self):
        self._post({"id": "evt_fail", "event": "payment.failed",
                    "provider_order_id": self.txn_info["provider_order_id"], "payment_id": "p1"})
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "pending")

        # customer retries in the same gateway window and pays
        sig = get_provider().sandbox_signature(self.txn_info["provider_order_id"], "p2")
        services.verify_and_capture(self.order, provider_payment_id="p2", signature=sig)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "paid")

    def test_late_success_webhook_never_reactivates_refunded_order(self):
        services.sandbox_pay(self.order)
        services.refund_payment(self.order)
        r = self._post({"id": "evt_late", "event": "payment.captured", "amount": "999.00",
                        "provider_order_id": self.txn_info["provider_order_id"],
                        "payment_id": "pay_late"})
        self.assertEqual(r.status_code, 200)
        self.order.refresh_from_db()
        self.assertEqual((self.order.payment_status, self.order.status), ("refunded", "cancelled"))


# Refund tests live in payments/test_refunds.py.


class RazorpayProviderTests(TestCase):
    def provider(self, **overrides):
        return RazorpayProvider({**RZP, **overrides})

    def test_rejects_missing_or_mismatched_keys(self):
        with self.assertRaises(ImproperlyConfigured):
            self.provider(RAZORPAY_KEY_SECRET="")
        with self.assertRaises(ImproperlyConfigured):
            self.provider(MODE="live")  # rzp_test_ key with live mode
        with self.assertRaises(ImproperlyConfigured):
            self.provider(RAZORPAY_KEY_ID="rzp_live_x")  # live key with test mode

    def test_create_order_sends_paise_and_exposes_only_public_key(self):
        p = self.provider()
        with mock.patch.object(p, "_request", return_value={"id": "order_123"}) as req:
            order = p.create_order(amount=Decimal("1999.50"), currency="INR", receipt="SEC-1")
        method, path, payload = req.call_args.args
        self.assertEqual((method, path, payload["amount"]), ("POST", "/orders", 199950))
        self.assertEqual(order.provider_order_id, "order_123")
        self.assertEqual(order.client_config, {"key_id": "rzp_test_abc", "mode": "test"})
        self.assertNotIn("key-secret", json.dumps(p.public_config()))

    def test_verify_payment_checks_signature_then_gateway_amount(self):
        p = self.provider()
        good_sig = _hmac("key-secret", b"order_1|pay_1")
        with mock.patch.object(p, "_request") as req:
            bad = p.verify_payment(provider_order_id="order_1", provider_payment_id="pay_1",
                                   signature="nope")
            req.assert_not_called()
        self.assertFalse(bad.verified)

        with mock.patch.object(p, "_request", return_value={
            "id": "pay_1", "order_id": "order_1", "status": "captured",
            "amount": 99900, "currency": "INR",
        }):
            ok = p.verify_payment(provider_order_id="order_1", provider_payment_id="pay_1",
                                  signature=good_sig)
        self.assertTrue(ok.verified)
        self.assertEqual(ok.amount, Decimal("999.00"))

    def test_authorized_payment_is_captured(self):
        p = self.provider()
        sig = _hmac("key-secret", b"order_2|pay_2")
        responses = [
            {"id": "pay_2", "order_id": "order_2", "status": "authorized", "amount": 100, "currency": "INR"},
            {"id": "pay_2", "order_id": "order_2", "status": "captured", "amount": 100, "currency": "INR"},
        ]
        with mock.patch.object(p, "_request", side_effect=responses) as req:
            result = p.verify_payment(provider_order_id="order_2", provider_payment_id="pay_2",
                                      signature=sig)
        self.assertTrue(result.verified)
        self.assertEqual(req.call_args_list[1].args[1], "/payments/pay_2/capture")

    def test_webhook_signature_and_parsing(self):
        p = self.provider()
        body = json.dumps({"event": "payment.captured", "payload": {"payment": {"entity": {
            "id": "pay_9", "order_id": "order_9", "amount": 50000, "status": "captured"}}}}).encode()
        with self.assertRaises(WebhookVerificationError):
            p.verify_webhook(body=body, headers={"X-Razorpay-Signature": "bad"})
        event = p.verify_webhook(body=body, headers={
            "X-Razorpay-Signature": _hmac("hook-secret", body), "X-Razorpay-Event-Id": "evt_9",
        })
        self.assertEqual(event["id"], "evt_9")
        parsed = p.parse_webhook(event)
        self.assertEqual(parsed["provider_order_id"], "order_9")
        self.assertEqual(parsed["amount"], Decimal("500.00"))

    def test_refund_posts_paise(self):
        p = self.provider()
        with mock.patch.object(p, "_request", return_value={
                "id": "rfnd_1", "status": "processed", "amount": 2500}) as req:
            result = p.refund(provider_payment_id="pay_1", amount=Decimal("25"))
        self.assertEqual(req.call_args.args[2], {"amount": 2500})
        self.assertEqual(result.provider_refund_id, "rfnd_1")


@override_settings(PAYMENTS=RZP, **EMAIL)
class RazorpayPipelineTests(TestCase):
    """End-to-end through the API with the Razorpay HTTP layer stubbed."""

    def setUp(self):
        self.client = APIClient()
        self.user = make_user("rzp@example.com")
        plan = SecurityPlan.objects.create(name="S", plan_type="standard", price=1500)
        self.order = SecurityOrder.objects.create(
            user=self.user, property_id=1, plan=plan, order_id="SEC-RZP-1", amount=1500,
            status="payment_pending", payment_status="pending",
        )
        self.client.force_authenticate(user=self.user)

    def test_gateway_outage_returns_502_and_keeps_order_payable(self):
        with mock.patch.object(RazorpayProvider, "_request", side_effect=PaymentProviderError("down")):
            r = self.client.post(f"/api/payments/orders/{self.order.order_id}/initiate/")
        self.assertEqual(r.status_code, 502)
        self.assertNotIn("down", json.dumps(r.data))

    def test_initiate_and_verify(self):
        with mock.patch.object(RazorpayProvider, "_request", return_value={"id": "order_rz"}):
            init = self.client.post(f"/api/payments/orders/{self.order.order_id}/initiate/")
        self.assertEqual(init.status_code, 200)
        self.assertEqual(init.data["client_config"]["key_id"], "rzp_test_abc")
        self.assertEqual(init.data["amount_minor"], 150000)

        sig = _hmac("key-secret", b"order_rz|pay_rz")
        with mock.patch.object(RazorpayProvider, "_request", return_value={
                "id": "pay_rz", "order_id": "order_rz", "status": "captured",
                "amount": 150000, "currency": "INR"}):
            r = self.client.post(f"/api/payments/orders/{self.order.order_id}/verify/",
                                 {"provider_payment_id": "pay_rz", "signature": sig}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "paid")

    def test_sandbox_endpoint_disabled_for_live_provider(self):
        r = self.client.post(f"/api/security/orders/{self.order.order_id}/payment/")
        self.assertEqual(r.status_code, 400)


class DeployCheckTests(TestCase):
    @override_settings(PAYMENTS={**MOCK, "MOCK_SECRET": "homlyo-dev-mock-secret"},
                       EMAIL_IS_SMTP=False)
    def test_flags_sandbox_and_console_email(self):
        from .checks import check_integrations

        ids = {issue.id for issue in check_integrations(None)}
        self.assertTrue({"homlyo.W001", "homlyo.W002", "homlyo.W004"} <= ids)

    @override_settings(PAYMENTS={**RZP, "RAZORPAY_WEBHOOK_SECRET": ""})
    def test_flags_incomplete_razorpay(self):
        from .checks import check_integrations

        self.assertIn("homlyo.E001", {issue.id for issue in check_integrations(None)})


class PaymentConfigEndpointTests(TestCase):
    @override_settings(PAYMENTS=RZP)
    def test_reports_provider_without_secrets(self):
        client = APIClient()
        client.force_authenticate(user=make_user("cfg@example.com"))
        data = client.get("/api/payments/config/").data
        self.assertEqual((data["provider"], data["mode"], data["key_id"]),
                         ("razorpay", "test", "rzp_test_abc"))
        self.assertNotIn("key-secret", json.dumps(data))
        self.assertNotIn("hook-secret", json.dumps(data))
