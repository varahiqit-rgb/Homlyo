from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from dashboard.models import Notification

from .models import MembershipCheckout, MembershipPlan, UserMembership
from .services import run_reminder_sweep

EMAIL_OVERRIDE = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
PAYMENTS_TEST = {"PROVIDER": "mock", "MODE": "test", "CURRENCY": "INR", "MOCK_SECRET": "test-secret"}


def make_user(email, role="user"):
    return User.objects.create_user(
        username=email, email=email, mobile=email.replace("@", "").replace(".", "")[:14],
        password="S3curePass!x9", is_verified=True, role=role,
    )


def make_plan(**overrides):
    data = dict(name="Marketplace Plus", price=499, duration_months=1, covers_marketplace=True)
    data.update(overrides)
    return MembershipPlan.objects.create(**data)


@override_settings(**EMAIL_OVERRIDE, PAYMENTS=PAYMENTS_TEST)
class MembershipCheckoutTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("buyer@example.com")
        self.other = make_user("other@example.com")
        self.plan = make_plan()
        self.client.force_authenticate(user=self.user)

    def test_create_checkout(self):
        r = self.client.post("/api/memberships/checkout/", {"plan_id": self.plan.id}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "created")
        self.assertEqual(MembershipCheckout.objects.filter(user=self.user).count(), 1)

    def test_sandbox_payment_activates_membership(self):
        checkout = MembershipCheckout.objects.create(user=self.user, plan=self.plan, amount=self.plan.price)
        url = f"/api/memberships/checkout/{checkout.checkout_id}/payment/"
        r = self.client.post(url, {}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        checkout.refresh_from_db()
        self.assertEqual(checkout.status, "paid")
        self.assertTrue(
            UserMembership.objects.filter(user=self.user, plan=self.plan, status="active").exists()
        )

    def test_duplicate_payment_is_idempotent(self):
        checkout = MembershipCheckout.objects.create(user=self.user, plan=self.plan, amount=self.plan.price)
        url = f"/api/memberships/checkout/{checkout.checkout_id}/payment/"
        self.client.post(url, {}, format="json")
        self.client.post(url, {}, format="json")
        self.assertEqual(
            UserMembership.objects.filter(user=self.user, plan=self.plan).count(), 1
        )

    def test_failed_payment_does_not_activate_membership(self):
        checkout = MembershipCheckout.objects.create(user=self.user, plan=self.plan, amount=self.plan.price)
        url = f"/api/memberships/checkout/{checkout.checkout_id}/payment/"
        r = self.client.post(url, {"simulate": "failure"}, format="json")
        self.assertEqual(r.status_code, 400)
        checkout.refresh_from_db()
        self.assertEqual(checkout.status, "payment_failed")
        self.assertFalse(UserMembership.objects.filter(user=self.user).exists())

    def test_cross_user_checkout_access_blocked(self):
        checkout = MembershipCheckout.objects.create(user=self.user, plan=self.plan, amount=self.plan.price)
        self.client.force_authenticate(user=self.other)
        r = self.client.get(f"/api/memberships/checkout/{checkout.checkout_id}/")
        self.assertEqual(r.status_code, 404)
        r = self.client.post(f"/api/memberships/checkout/{checkout.checkout_id}/payment/", {}, format="json")
        self.assertEqual(r.status_code, 404)

    def test_my_membership_summary(self):
        r = self.client.get("/api/memberships/my/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["free_used"], 0)
        self.assertEqual(r.data["free_remaining"], 5)
        self.assertTrue(r.data["can_post_property"])
        self.assertFalse(r.data["has_marketplace_membership"])

    def test_never_shows_membership_active_for_uncovered_service(self):
        checkout = MembershipCheckout.objects.create(user=self.user, plan=self.plan, amount=self.plan.price)
        self.client.post(f"/api/memberships/checkout/{checkout.checkout_id}/payment/", {}, format="json")
        r = self.client.get("/api/memberships/my/")
        self.assertTrue(r.data["has_marketplace_membership"])
        self.assertFalse(r.data["has_verification_membership"])
        self.assertFalse(r.data["has_protection_membership"])


@override_settings(**EMAIL_OVERRIDE)
class MembershipReminderTests(TestCase):
    def setUp(self):
        self.user = make_user("reminder@example.com")
        self.plan = make_plan()

    def _checkout(self, created_at_delta):
        checkout = MembershipCheckout.objects.create(user=self.user, plan=self.plan, amount=self.plan.price)
        MembershipCheckout.objects.filter(pk=checkout.pk).update(
            created_at=timezone.now() - created_at_delta
        )
        checkout.refresh_from_db()
        return checkout

    def test_first_reminder_sent_once_after_delay(self):
        checkout = self._checkout(timedelta(minutes=31))
        result = run_reminder_sweep()
        self.assertEqual(result["reminders_sent"], 1)
        checkout.refresh_from_db()
        self.assertEqual(checkout.reminder_stage, "first_sent")
        self.assertEqual(Notification.objects.filter(user=self.user, notification_type="membership").count(), 1)

        # Running again immediately must not duplicate the same-stage reminder.
        result2 = run_reminder_sweep()
        self.assertEqual(result2["reminders_sent"], 0)
        self.assertEqual(Notification.objects.filter(user=self.user, notification_type="membership").count(), 1)

    def test_second_reminder_after_24h(self):
        checkout = self._checkout(timedelta(hours=25))
        MembershipCheckout.objects.filter(pk=checkout.pk).update(
            reminder_stage="first_sent",
            last_reminder_at=timezone.now() - timedelta(hours=25),
        )
        result = run_reminder_sweep()
        self.assertEqual(result["reminders_sent"], 1)
        checkout.refresh_from_db()
        self.assertEqual(checkout.reminder_stage, "second_sent")

    def test_completed_payment_stops_reminders(self):
        checkout = self._checkout(timedelta(minutes=31))
        checkout.status = "paid"
        checkout.save(update_fields=["status"])
        result = run_reminder_sweep()
        self.assertEqual(result["reminders_sent"], 0)

    def test_dismissed_checkout_gets_no_reminder(self):
        checkout = self._checkout(timedelta(minutes=31))
        checkout.dismissed_at = timezone.now()
        checkout.save(update_fields=["dismissed_at"])
        result = run_reminder_sweep()
        self.assertEqual(result["reminders_sent"], 0)

    def test_stale_checkout_expires(self):
        self._checkout(timedelta(days=8))
        result = run_reminder_sweep()
        self.assertEqual(result["expired"], 1)
        self.assertEqual(MembershipCheckout.objects.first().status, "expired")


@override_settings(**EMAIL_OVERRIDE)
class MembershipReminderEmailTests(TestCase):
    def test_reminder_is_also_emailed_once_to_the_checkout_owner(self):
        from django.core import mail

        user = make_user("reminder-mail@example.com")
        plan = make_plan()
        checkout = MembershipCheckout.objects.create(user=user, plan=plan, amount=plan.price)
        MembershipCheckout.objects.filter(pk=checkout.pk).update(
            created_at=timezone.now() - timedelta(minutes=31)
        )
        mail.outbox.clear()
        run_reminder_sweep()
        reminders = [m for m in mail.outbox if m.extra_headers.get("X-HOMLYO-Event") == "membership_reminder"]
        self.assertEqual(len(reminders), 1)
        self.assertEqual(reminders[0].to, ["reminder-mail@example.com"])

        run_reminder_sweep()  # same stage again -> no duplicate e-mail
        reminders = [m for m in mail.outbox if m.extra_headers.get("X-HOMLYO-Event") == "membership_reminder"]
        self.assertEqual(len(reminders), 1)
