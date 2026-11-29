import hashlib
import hmac
import json

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from security.models import SecurityOrder, SecurityPlan
from .factory import get_provider
from .models import PaymentTransaction, WebhookEvent

PAYMENTS_TEST = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    PAYMENTS={
        "PROVIDER": "mock",
        "MODE": "test",
        "CURRENCY": "INR",
        "MOCK_SECRET": "unit-test-secret",
        "RAZORPAY_KEY_ID": "",
        "RAZORPAY_KEY_SECRET": "",
        "RAZORPAY_WEBHOOK_SECRET": "",
    },
)


def make_user(email):
    return User.objects.create_user(
        username=email, email=email, mobile=email.replace("@", "")[:14],
        password="S3curePass!x9", is_verified=True,
    )


@override_settings(**PAYMENTS_TEST)
class PaymentFlowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("payer@example.com")
        self.stranger = make_user("stranger@example.com")
        self.plan = SecurityPlan.objects.create(
            name="Standard", plan_type="standard", description="d",
            price=1999, duration_months=3,
        )
        self.order = SecurityOrder.objects.create(
            user=self.user, property_id=1, plan=self.plan, order_id="SEC-TEST-1",
            amount=1999, status="payment_pending", payment_status="pending",
        )
        self.client.force_authenticate(user=self.user)

    def _initiate(self):
        return self.client.post(f"/api/payments/orders/{self.order.order_id}/initiate/")

    def test_initiate_creates_pending_transaction_without_secrets(self):
        resp = self._initiate()
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data["provider"], "mock")
        self.assertIn("key_id", resp.data["client_config"])
        blob = json.dumps(resp.data).lower()
        self.assertNotIn("secret", blob)
        self.assertNotIn("unit-test-secret", blob)
        txn = PaymentTransaction.objects.get(order=self.order)
        self.assertEqual(txn.status, "pending")

    def test_verify_rejects_forged_signature_and_does_not_mark_paid(self):
        self._initiate()
        resp = self.client.post(
            f"/api/payments/orders/{self.order.order_id}/verify/",
            {"provider_payment_id": "mock_pay_x", "signature": "frontend-says-success"},
            format="json",
        )
        self.assertEqual(resp.status_code, 400)
        self.order.refresh_from_db()
        self.assertNotEqual(self.order.payment_status, "paid")
        self.assertFalse(PaymentTransaction.objects.filter(order=self.order, status="captured").exists())

    def test_verify_with_valid_signature_captures_and_activates(self):
        self._initiate()
        txn = PaymentTransaction.objects.get(order=self.order)
        provider = get_provider()
        payment_id = "mock_pay_ok"
        signature = provider.sandbox_signature(txn.provider_order_id, payment_id)

        with self.captureOnCommitCallbacks(execute=True):
            resp = self.client.post(
                f"/api/payments/orders/{self.order.order_id}/verify/",
                {"provider_payment_id": payment_id, "signature": signature},
                format="json",
            )
        self.assertEqual(resp.status_code, 200, resp.data)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "paid")
        self.assertEqual(self.order.status, "active")
        self.assertIsNotNone(self.order.start_date)
        self.assertIsNotNone(self.order.end_date)
        txn.refresh_from_db()
        self.assertEqual(txn.status, "captured")
        self.assertTrue(txn.signature_digest)

        from django.core import mail
        self.assertTrue(any("payment successful" in m.subject.lower() for m in mail.outbox))

    def test_double_verify_is_idempotent(self):
        self._initiate()
        txn = PaymentTransaction.objects.get(order=self.order)
        provider = get_provider()
        sig = provider.sandbox_signature(txn.provider_order_id, "pay1")
        body = {"provider_payment_id": "pay1", "signature": sig}
        url = f"/api/payments/orders/{self.order.order_id}/verify/"

        r1 = self.client.post(url, body, format="json")
        r2 = self.client.post(url, body, format="json")
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(
            PaymentTransaction.objects.filter(order=self.order, status="captured").count(), 1
        )

    def test_cannot_pay_someone_elses_order(self):
        self.client.force_authenticate(user=self.stranger)
        self.assertEqual(self._initiate().status_code, 404)
        r = self.client.post(
            f"/api/payments/orders/{self.order.order_id}/verify/",
            {"provider_payment_id": "x", "signature": "y"}, format="json",
        )
        self.assertEqual(r.status_code, 404)

    def test_legacy_sandbox_pay_endpoint_completes_payment(self):
        r = self.client.post(f"/api/security/orders/{self.order.order_id}/payment/")
        self.assertEqual(r.status_code, 200, r.data)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "paid")
        self.assertEqual(
            PaymentTransaction.objects.filter(order=self.order, status="captured").count(), 1
        )

    def test_legacy_sandbox_pay_simulate_failure(self):
        r = self.client.post(
            f"/api/security/orders/{self.order.order_id}/payment/",
            {"simulate": "failure"}, format="json",
        )
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["detail"], "Payment verification failed.")
        self.order.refresh_from_db()
        self.assertNotEqual(self.order.payment_status, "paid")

    def test_failed_payment_is_persisted_and_emails_the_customer(self):
        from django.core import mail

        with self.captureOnCommitCallbacks(execute=True):
            r = self.client.post(
                f"/api/security/orders/{self.order.order_id}/payment/",
                {"simulate": "failure"}, format="json",
            )
        self.assertEqual(r.status_code, 400)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "failed")
        self.assertEqual(
            PaymentTransaction.objects.filter(order=self.order, status="failed").count(), 1
        )
        self.assertTrue(
            any("payment failed" in m.subject.lower() for m in mail.outbox)
        )

    def test_retry_after_failure_succeeds(self):
        # 1) fail
        self.client.post(
            f"/api/security/orders/{self.order.order_id}/payment/",
            {"simulate": "failure"}, format="json",
        )
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "failed")

        # 2) retry -> success
        r = self.client.post(
            f"/api/security/orders/{self.order.order_id}/payment/",
            {"simulate": "success"}, format="json",
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "paid")
        self.assertEqual(self.order.status, "active")
        self.assertEqual(
            PaymentTransaction.objects.filter(order=self.order, status="captured").count(), 1
        )

    def test_cancel_marks_order_cancelled(self):
        r = self.client.post(f"/api/payments/orders/{self.order.order_id}/cancel/")
        self.assertEqual(r.status_code, 200, r.data)
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, "cancelled")
        # a cancelled order can't then be paid
        pay = self.client.post(f"/api/security/orders/{self.order.order_id}/payment/")
        self.assertEqual(pay.status_code, 400)

    def test_my_payments_history_is_scoped_and_leaks_no_secrets(self):
        # one paid transaction for this user
        self.client.post(f"/api/security/orders/{self.order.order_id}/payment/")

        # a transaction belonging to someone else must NOT appear
        other_plan = SecurityPlan.objects.create(
            name="X", plan_type="basic", description="d", price=1, duration_months=1
        )
        other_order = SecurityOrder.objects.create(
            user=self.stranger, property_id=9, plan=other_plan, order_id="SEC-OTHER-P",
            amount=1, status="payment_pending", payment_status="pending",
        )
        self.client.force_authenticate(user=self.stranger)
        self.client.post(f"/api/security/orders/{other_order.order_id}/payment/")

        self.client.force_authenticate(user=self.user)
        r = self.client.get("/api/payments/mine/")
        self.assertEqual(r.status_code, 200)
        rows = r.data.get("results", r.data)
        self.assertTrue(rows)
        for row in rows:
            self.assertEqual(row["order_id"], self.order.order_id)  # scoped
            self.assertNotIn("signature_digest", row)
            self.assertNotIn("raw_response", row)
            self.assertNotIn("idempotency_key", row)


@override_settings(**PAYMENTS_TEST)
class WebhookTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("wh@example.com")
        self.plan = SecurityPlan.objects.create(
            name="Basic", plan_type="basic", description="d", price=999, duration_months=1
        )
        self.order = SecurityOrder.objects.create(
            user=self.user, property_id=1, plan=self.plan, order_id="SEC-WH-1",
            amount=999, status="payment_pending", payment_status="pending",
        )

    def _post(self, payload, sign=True):
        body = json.dumps(payload).encode()
        headers = {}
        if sign:
            sig = hmac.new(b"unit-test-secret", body, hashlib.sha256).hexdigest()
            headers["HTTP_X_HOMLYO_SIGNATURE"] = sig
        return self.client.generic(
            "POST", "/api/payments/webhook/", body, content_type="application/json", **headers
        )

    def test_unsigned_webhook_is_rejected(self):
        r = self._post({"id": "evt_1", "event": "payment.captured"}, sign=False)
        self.assertEqual(r.status_code, 403)

    def test_signed_webhook_marks_order_paid_and_dedupes(self):
        payload = {"id": "evt_1", "event": "payment.captured",
                   "order_id": self.order.order_id, "payment_id": "pay_wh_1"}
        r1 = self._post(payload)
        self.assertEqual(r1.status_code, 200)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "paid")

        r2 = self._post(payload)
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r2.data.get("status"), "duplicate_ignored")
        self.assertEqual(WebhookEvent.objects.filter(event_id="evt_1").count(), 1)
