from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from properties.models import Property
from .models import SecurityOrder, SecurityPlan

EMAIL_OVERRIDE = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")


def make_user(email, role="user"):
    return User.objects.create_user(
        username=email, email=email, mobile=email.replace("@", "")[:14],
        password="S3curePass!x9", is_verified=True, role=role,
    )


@override_settings(**EMAIL_OVERRIDE)
class SecurityOrderTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("owner-s@example.com")
        self.other = make_user("other-s@example.com")
        self.plan = SecurityPlan.objects.create(
            name="Premium", plan_type="premium", description="d", price=4999, duration_months=6
        )
        self.owned = Property.objects.create(
            owner=self.owner, title="Owned Home", property_type="house", purpose="sale",
            description="x" * 20, price=1, location="l", city="c", state="s", area=1,
            is_verified=True,
        )
        self.foreign = Property.objects.create(
            owner=self.other, title="Foreign Home", property_type="house", purpose="sale",
            description="x" * 20, price=1, location="l", city="c", state="s", area=1,
            is_verified=True,
        )

    def test_cannot_create_order_for_property_you_do_not_own(self):
        self.client.force_authenticate(user=self.owner)
        r = self.client.post(
            "/api/security/orders/",
            {"property_id": self.foreign.id, "plan_id": self.plan.id}, format="json",
        )
        self.assertEqual(r.status_code, 400)
        self.assertIn("your own property", str(r.data).lower())

    def test_can_create_order_for_own_property(self):
        self.client.force_authenticate(user=self.owner)
        r = self.client.post(
            "/api/security/orders/",
            {"property_id": self.owned.id, "plan_id": self.plan.id}, format="json",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["payment_status"], "pending")
        order = SecurityOrder.objects.get(order_id=r.data["order_id"])
        self.assertEqual(order.user, self.owner)

    def test_duplicate_pending_order_is_blocked(self):
        self.client.force_authenticate(user=self.owner)
        body = {"property_id": self.owned.id, "plan_id": self.plan.id}
        self.assertEqual(self.client.post("/api/security/orders/", body, format="json").status_code, 201)
        r2 = self.client.post("/api/security/orders/", body, format="json")
        self.assertEqual(r2.status_code, 400)

    def test_order_list_is_scoped_to_requesting_user(self):
        SecurityOrder.objects.create(
            user=self.other, property_id=self.foreign.id, plan=self.plan,
            order_id="SEC-OTHER", amount=1, status="pending", payment_status="pending",
        )
        self.client.force_authenticate(user=self.owner)
        r = self.client.get("/api/security/orders/")
        self.assertEqual(r.status_code, 200)
        order_ids = {row["order_id"] for row in r.data.get("results", r.data)}
        self.assertNotIn("SEC-OTHER", order_ids)

    def test_cannot_read_another_users_order_detail(self):
        SecurityOrder.objects.create(
            user=self.other, property_id=self.foreign.id, plan=self.plan,
            order_id="SEC-PRIV", amount=1, status="pending", payment_status="pending",
        )
        self.client.force_authenticate(user=self.owner)
        r = self.client.get("/api/security/orders/SEC-PRIV/")
        self.assertEqual(r.status_code, 404)

    def test_security_endpoints_require_authentication(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get("/api/security/orders/").status_code, 401)
        self.assertEqual(self.client.get("/api/security/plans/").status_code, 401)


@override_settings(**EMAIL_OVERRIDE)
class SecurityAssessmentDecisionTests(TestCase):
    """Property Protection inspection workflow: an admin/staff decision is
    the only way an assessment advances past "requested".
    """

    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("assess-owner@example.com")
        self.admin = make_user("assess-admin@example.com", role="admin")
        self.plan = SecurityPlan.objects.create(
            name="Standard", plan_type="standard", description="d", price=2999, duration_months=3
        )
        self.prop = Property.objects.create(
            owner=self.owner, title="Assessed Home", property_type="house", purpose="sale",
            description="x" * 20, price=1, location="l", city="c", state="s", area=1,
            is_verified=True,
        )
        self.client.force_authenticate(user=self.owner)
        r = self.client.post(
            "/api/security/assessments/", {"property_id": self.prop.id}, format="json"
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assessment_id = r.data["id"]

    def _decision_url(self):
        return f"/api/security/assessments/{self.assessment_id}/decision/"

    def test_non_admin_cannot_decide(self):
        self.client.force_authenticate(user=self.owner)
        r = self.client.post(self._decision_url(), {"decision": "start"}, format="json")
        self.assertEqual(r.status_code, 403)

    def test_full_lifecycle_schedule_start_complete(self):
        self.client.force_authenticate(user=self.admin)

        r = self.client.post(
            self._decision_url(),
            {"decision": "schedule", "scheduled_date": "2026-12-01"},
            format="json",
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "scheduled")

        r = self.client.post(self._decision_url(), {"decision": "start"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "in_progress")

        r = self.client.post(
            self._decision_url(),
            {"decision": "complete", "eligibility": "eligible", "recommended_plan": self.plan.id},
            format="json",
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "completed")
        self.assertEqual(r.data["eligibility"], "eligible")
        self.assertEqual(r.data["recommended_plan"], self.plan.id)

    def test_complete_requires_eligibility(self):
        self.client.force_authenticate(user=self.admin)
        self.client.post(self._decision_url(), {"decision": "start"}, format="json")
        r = self.client.post(self._decision_url(), {"decision": "complete"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_cannot_schedule_a_completed_assessment(self):
        self.client.force_authenticate(user=self.admin)
        self.client.post(self._decision_url(), {"decision": "start"}, format="json")
        self.client.post(
            self._decision_url(), {"decision": "complete", "eligibility": "eligible"}, format="json"
        )
        r = self.client.post(
            self._decision_url(), {"decision": "schedule", "scheduled_date": "2026-12-01"}, format="json"
        )
        self.assertEqual(r.status_code, 400)

    def test_cancel_from_requested(self):
        self.client.force_authenticate(user=self.admin)
        r = self.client.post(self._decision_url(), {"decision": "cancel"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "cancelled")

    def test_admin_list_endpoint_returns_all_assessments(self):
        self.client.force_authenticate(user=self.admin)
        r = self.client.get("/api/security/assessments/admin/")
        self.assertEqual(r.status_code, 200)
        ids = {row["id"] for row in r.data.get("results", r.data)}
        self.assertIn(self.assessment_id, ids)
