"""Assessment roles, strict ownership and protection expiry."""

from datetime import timedelta
from io import StringIO

from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from memberships.models import MembershipPlan, UserMembership
from properties.models import Property

from .models import SecurityAssessment, SecurityOrder, SecurityPlan
from .selectors import protected_property_ids

EMAIL = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
_counter = iter(range(10_000))


def make_user(email, role="user"):
    return User.objects.create_user(
        username=email, email=email, mobile=f"+1777{next(_counter):07d}",
        password="S3curePass!x9", is_verified=True, role=role,
    )


def make_property(owner):
    return Property.objects.create(
        owner=owner, title="Hill Cottage", property_type="house", purpose="use",
        description="d", price=100, location="l", city="Ooty", state="TN", area=50,
    )


@override_settings(**EMAIL)
class AssessmentRoleTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("a-owner@example.com")
        self.assessment = SecurityAssessment.objects.create(
            user=self.owner, property_id=make_property(self.owner).id,
        )

    def test_security_executive_runs_queue_and_owner_is_emailed(self):
        executive = make_user("exec@example.com", role="security_executive")
        self.client.force_authenticate(user=executive)
        self.assertEqual(self.client.get("/api/security/assessments/admin/").status_code, 200)
        r = self.client.post(
            f"/api/security/assessments/{self.assessment.id}/decision/",
            {"decision": "schedule", "scheduled_date": "2026-12-01"}, format="json",
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(any(m.to == [self.owner.email] for m in mail.outbox))

    def test_legal_expert_cannot_run_assessments(self):
        self.client.force_authenticate(user=make_user("l@example.com", role="legal_expert"))
        self.assertEqual(self.client.get("/api/security/assessments/admin/").status_code, 403)


class StrictOwnershipTests(TestCase):
    def test_privileged_non_admin_and_unowned_listings_are_blocked(self):
        client = APIClient()
        plan = SecurityPlan.objects.create(name="B", plan_type="basic", price=10)
        legal = make_user("l2@example.com", role="legal_expert")
        someone = make_user("s@example.com")
        targets = [make_property(someone), make_property(None)]
        client.force_authenticate(user=legal)
        for prop in targets:
            r = client.post("/api/security/orders/", {"property_id": prop.id, "plan_id": plan.id},
                            format="json")
            self.assertEqual(r.status_code, 400)
            r = client.post("/api/security/assessments/", {"property_id": prop.id}, format="json")
            self.assertEqual(r.status_code, 400)


class ExpiryTests(TestCase):
    def setUp(self):
        self.user = make_user("exp@example.com")
        self.plan = SecurityPlan.objects.create(name="S", plan_type="standard", price=10)
        today = timezone.localdate()
        self.lapsed = SecurityOrder.objects.create(
            user=self.user, property_id=1, plan=self.plan, order_id="SEC-LAPSED", amount=10,
            status="active", payment_status="paid",
            start_date=today - timedelta(days=60), end_date=today - timedelta(days=1),
        )
        self.current = SecurityOrder.objects.create(
            user=self.user, property_id=2, plan=self.plan, order_id="SEC-CURRENT", amount=10,
            status="active", payment_status="paid",
            start_date=today, end_date=today + timedelta(days=30),
        )
        mplan = MembershipPlan.objects.create(name="M", price=1, covers_marketplace=True)
        self.membership = UserMembership.objects.create(
            user=self.user, plan=mplan, expires_at=timezone.now() - timedelta(minutes=1),
        )

    def test_lapsed_order_is_not_reported_as_protected(self):
        self.assertEqual(protected_property_ids(self.user), {2})

    def test_expire_subscriptions_command(self):
        out = StringIO()
        call_command("expire_subscriptions", "--dry-run", stdout=out)
        self.lapsed.refresh_from_db()
        self.assertEqual(self.lapsed.status, "active")

        call_command("expire_subscriptions", stdout=StringIO())
        self.lapsed.refresh_from_db()
        self.current.refresh_from_db()
        self.membership.refresh_from_db()
        self.assertEqual(self.lapsed.status, "expired")
        self.assertEqual(self.current.status, "active")
        self.assertEqual(self.membership.status, "expired")


class SeedSecurityPlansTests(TestCase):
    def test_creates_missing_plans_and_never_overwrites(self):
        SecurityPlan.objects.create(name="My Basic", plan_type="basic", price=123)
        call_command("seed_security_plans", stdout=StringIO())
        call_command("seed_security_plans", stdout=StringIO())
        self.assertEqual(SecurityPlan.objects.count(), 3)
        self.assertEqual(SecurityPlan.objects.get(plan_type="basic").price, 123)
