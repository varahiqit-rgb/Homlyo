"""Refund workflow: authorization, full-amount rule, idempotency, duplicate
prevention, gateway failure, membership refunds and refund webhooks.
No real refund is ever issued (mock provider / stubbed Razorpay HTTP)."""

import hashlib
import hmac
import json
from datetime import timedelta
from unittest import mock

from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from memberships.models import MembershipCheckout, MembershipPlan, UserMembership
from security.models import SecurityOrder, SecurityPlan

from . import services
from .models import PaymentRefund
from .providers.base import PaymentProviderError
from .providers.mock import MockPaymentProvider
from .providers.razorpay import RazorpayProvider

MOCK = {"PROVIDER": "mock", "MODE": "test", "CURRENCY": "INR", "MOCK_SECRET": "unit-test-secret",
        "RAZORPAY_KEY_ID": "", "RAZORPAY_KEY_SECRET": "", "RAZORPAY_WEBHOOK_SECRET": ""}
EMAIL = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
_n = iter(range(10_000))


def make_user(email, role="user"):
    return User.objects.create_user(username=email, email=email, mobile=f"+1999{next(_n):07d}",
                                    password="S3curePass!x9", is_verified=True, role=role)


@override_settings(PAYMENTS=MOCK, **EMAIL)
class RefundBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.customer = make_user("cust@example.com")
        self.admin = make_user("staff@example.com", role="admin")
        plan = SecurityPlan.objects.create(name="Std", plan_type="standard", price=1500)
        self.order = SecurityOrder.objects.create(
            user=self.customer, property_id=1, plan=plan, order_id="SEC-RF-1", amount=1500,
            status="payment_pending", payment_status="pending")
        services.sandbox_pay(self.order)
        self.order.refresh_from_db()

    def post(self, user, payload, key=None):
        self.client.force_authenticate(user=user)
        headers = {"HTTP_IDEMPOTENCY_KEY": key} if key else {}
        return self.client.post("/api/payments/refunds/", payload, format="json", **headers)


class RefundApiTests(RefundBase):
    def test_customer_and_anonymous_cannot_refund(self):
        self.assertEqual(self.post(self.customer, {"reference": "SEC-RF-1"}).status_code, 403)
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.post("/api/payments/refunds/", {"reference": "SEC-RF-1"},
                                          format="json").status_code, 401)
        self.assertFalse(PaymentRefund.objects.exists())

    def test_full_refund_succeeds_and_revokes_the_plan(self):
        r = self.post(self.admin, {"reference": "SEC-RF-1", "reason": "Customer request"})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data["status"], r.data["amount"]), ("processed", "1500.00"))
        self.order.refresh_from_db()
        self.assertEqual((self.order.payment_status, self.order.status), ("refunded", "cancelled"))
        refund = PaymentRefund.objects.get()
        self.assertEqual(refund.requested_by, self.admin)
        self.assertTrue(any("Refund" in m.subject for m in mail.outbox))

    def test_partial_and_invalid_amounts_rejected(self):
        for amount in ("100.00", "1500.01", "-5", "0"):
            r = self.post(self.admin, {"reference": "SEC-RF-1", "amount": amount})
            self.assertEqual(r.status_code, 400, amount)
        self.assertFalse(PaymentRefund.objects.exists())
        r = self.post(self.admin, {"reference": "SEC-RF-1", "amount": "1500.00"})
        self.assertEqual(r.status_code, 201)

    def test_duplicate_request_is_blocked(self):
        self.assertEqual(self.post(self.admin, {"reference": "SEC-RF-1"}).status_code, 201)
        second = self.post(self.admin, {"reference": "SEC-RF-1"})
        self.assertEqual(second.status_code, 409)
        self.assertEqual(PaymentRefund.objects.count(), 1)

    def test_idempotency_key_replay_returns_same_refund(self):
        first = self.post(self.admin, {"reference": "SEC-RF-1"}, key="abc-123")
        replay = self.post(self.admin, {"reference": "SEC-RF-1"}, key="abc-123")
        self.assertEqual((first.status_code, replay.status_code), (201, 200))
        self.assertEqual(first.data["id"], replay.data["id"])
        self.assertEqual(PaymentRefund.objects.count(), 1)

    def test_unpaid_or_unknown_order(self):
        self.assertEqual(self.post(self.admin, {"reference": "SEC-NOPE"}).status_code, 404)
        unpaid = SecurityOrder.objects.create(
            user=self.customer, property_id=2, plan=self.order.plan, order_id="SEC-UNPAID",
            amount=1500, status="payment_pending", payment_status="pending")
        self.assertEqual(self.post(self.admin, {"reference": unpaid.order_id}).status_code, 400)

    def test_gateway_failure_records_failed_refund_and_allows_retry(self):
        with mock.patch.object(MockPaymentProvider, "refund", side_effect=PaymentProviderError("x")):
            r = self.post(self.admin, {"reference": "SEC-RF-1"})
        self.assertEqual(r.status_code, 400)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, "paid")  # nothing revoked
        self.assertEqual(PaymentRefund.objects.get().status, "failed")
        self.assertEqual(self.post(self.admin, {"reference": "SEC-RF-1"}).status_code, 201)

    def test_customer_history_shows_refund_status_and_list_is_staff_only(self):
        self.post(self.admin, {"reference": "SEC-RF-1"})
        self.client.force_authenticate(user=self.customer)
        rows = self.client.get("/api/payments/mine/").data
        rows = rows.get("results", rows)
        self.assertEqual(rows[0]["refund_status"], "processed")
        self.assertEqual(self.client.get("/api/payments/refunds/").status_code, 403)
        self.client.force_authenticate(user=self.admin)
        self.assertEqual(self.client.get("/api/payments/refunds/").data["count"], 1)


@override_settings(PAYMENTS=MOCK, **EMAIL)
class MembershipRefundTests(TestCase):
    def test_refund_removes_only_the_refunded_period(self):
        user = make_user("mem@example.com")
        plan = MembershipPlan.objects.create(name="Plus", price=499, duration_months=1,
                                             covers_marketplace=True)
        first = MembershipCheckout.objects.create(user=user, plan=plan, amount=499)
        second = MembershipCheckout.objects.create(user=user, plan=plan, amount=499)
        services.sandbox_pay(first)
        services.sandbox_pay(second)
        membership = UserMembership.objects.get(user=user)
        expiry_two_periods = membership.expires_at

        services.refund_payment(second, reason="test")
        membership.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual(second.status, "refunded")
        self.assertEqual(membership.status, "active")
        self.assertEqual(expiry_two_periods - membership.expires_at, timedelta(days=30))

        services.refund_payment(first, reason="test")
        membership.refresh_from_db()
        self.assertEqual(membership.status, "cancelled")
        self.assertLessEqual(membership.expires_at, timezone.now())


@override_settings(PAYMENTS=MOCK, **EMAIL)
class RefundWebhookTests(RefundBase):
    def _post_webhook(self, payload):
        body = json.dumps(payload).encode()
        sig = hmac.new(b"unit-test-secret", body, hashlib.sha256).hexdigest()
        self.client.force_authenticate(user=None)
        return self.client.generic("POST", "/api/payments/webhook/", body,
                                   content_type="application/json", HTTP_X_HOMLYO_SIGNATURE=sig)

    def _pending_refund(self):
        from .providers.base import RefundResult

        with mock.patch.object(MockPaymentProvider, "refund",
                               return_value=RefundResult(provider_refund_id="rf_1", status="pending")):
            services.refund_payment(self.order)
        return PaymentRefund.objects.get()

    def test_processed_webhook_completes_pending_refund_once(self):
        refund = self._pending_refund()
        self.assertEqual(refund.status, "pending")
        self._post_webhook({"id": "evt_r1", "event": "refund.processed", "refund_id": "rf_1"})
        refund.refresh_from_db()
        self.assertEqual(refund.status, "processed")
        again = self._post_webhook({"id": "evt_r1", "event": "refund.processed", "refund_id": "rf_1"})
        self.assertEqual(again.data["status"], "duplicate_ignored")

    def test_failed_refund_webhook_flags_order_for_retry_without_reactivating(self):
        self._pending_refund()
        self._post_webhook({"id": "evt_r2", "event": "refund.failed", "refund_id": "rf_1"})
        self.order.refresh_from_db()
        self.assertEqual((self.order.payment_status, self.order.status), ("refund_failed", "cancelled"))
        # an operator can retry
        self.assertEqual(self.post(self.admin, {"reference": "SEC-RF-1"}).status_code, 201)

    def test_late_payment_webhook_after_refund_is_ignored(self):
        self._pending_refund()
        txn = self.order.transactions.get(status="captured")
        self._post_webhook({"id": "evt_late", "event": "payment.captured",
                            "provider_order_id": txn.provider_order_id, "payment_id": "x",
                            "amount": "1500.00"})
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, "cancelled")


class RazorpayRefundWebhookParsingTests(TestCase):
    def test_refund_entity_is_parsed(self):
        p = RazorpayProvider({"MODE": "test", "RAZORPAY_KEY_ID": "rzp_test_a",
                              "RAZORPAY_KEY_SECRET": "s", "RAZORPAY_WEBHOOK_SECRET": "w"})
        parsed = p.parse_webhook({"event": "refund.processed", "payload": {
            "refund": {"entity": {"id": "rfnd_9", "payment_id": "pay_9", "amount": 100}}}})
        self.assertEqual((parsed["event_type"], parsed["provider_refund_id"]),
                         ("refund.processed", "rfnd_9"))
