"""Dashboard summary: the three module blocks are reported separately and
scoped to the caller.
"""
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from properties.models import Property
from security.models import SecurityAssessment, SecurityPlan
from .models import PropertySecurity

EMAIL_OVERRIDE = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")


def make_user(email, role="user"):
    return User.objects.create_user(
        username=email, email=email, mobile=email.replace("@", "")[:14],
        password="S3curePass!x9", is_verified=True, role=role,
    )


def a_property(owner, status_value):
    return Property.objects.create(
        owner=owner, title=f"{status_value} home", property_type="house",
        purpose="use", description="x" * 20, price=1, location="l", city="c",
        state="s", area=1,
        is_verified=(status_value == "approved"),
        verification_status=status_value,
    )


@override_settings(**EMAIL_OVERRIDE)
class DashboardSummaryTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user = make_user("summary@example.com")
        self.stranger = make_user("stranger-sum@example.com")

        a_property(self.user, "approved")
        a_property(self.user, "approved")
        a_property(self.user, "pending")
        a_property(self.user, "rejected")
        a_property(self.stranger, "approved")  # must not count

        self.plan = SecurityPlan.objects.create(
            name="Basic", plan_type="basic", description="d",
            price=999, duration_months=1,
        )
        PropertySecurity.objects.create(
            user=self.user, property_id=1, plan=self.plan, status="active",
            security_code="HOM-SEC-1",
        )
        SecurityAssessment.objects.create(
            user=self.user, property_id=3, status="requested",
        )

    def test_summary_splits_the_three_modules_and_is_scoped(self):
        self.client.force_authenticate(user=self.user)
        r = self.client.get("/api/dashboard/summary/")
        self.assertEqual(r.status_code, 200, r.data)

        self.assertEqual(r.data["properties"]["total"], 4)
        self.assertEqual(r.data["properties"]["approved"], 2)
        self.assertEqual(r.data["properties"]["pending"], 1)
        self.assertEqual(r.data["properties"]["rejected"], 1)

        self.assertEqual(r.data["verification"]["submitted"], 4)
        self.assertEqual(r.data["verification"]["approved"], 2)
        self.assertIn("timeline", r.data["verification"]["latest"])

        self.assertEqual(r.data["secure_property"]["protected"], 1)
        self.assertEqual(r.data["secure_property"]["assessment_pending"], 1)

    def test_summary_requires_auth(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(
            self.client.get("/api/dashboard/summary/").status_code, 401
        )

    def test_summary_is_empty_for_a_new_user(self):
        self.client.force_authenticate(user=self.stranger)
        r = self.client.get("/api/dashboard/summary/")
        self.assertEqual(r.data["properties"]["total"], 1)  # only their own
        self.assertEqual(r.data["secure_property"]["protected"], 0)
        self.assertIsNotNone(r.data["verification"]["latest"])
