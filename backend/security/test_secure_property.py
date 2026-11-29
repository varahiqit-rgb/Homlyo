"""Secure Property module: assessments + eligible properties. This flow is
independent of listing verification and never changes public visibility.
"""
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from properties.models import Property
from .models import SecurityAssessment, SecurityPlan

EMAIL_OVERRIDE = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")


def make_user(email, role="user"):
    return User.objects.create_user(
        username=email, email=email, mobile=email.replace("@", "")[:14],
        password="S3curePass!x9", is_verified=True, role=role,
    )


@override_settings(**EMAIL_OVERRIDE)
class SecurityAssessmentTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("owner-a@example.com")
        self.other = make_user("other-a@example.com")
        self.plan = SecurityPlan.objects.create(
            name="Premium", plan_type="premium", description="d",
            price=4999, duration_months=6,
        )
        self.owned = Property.objects.create(
            owner=self.owner, title="Owned", property_type="house", purpose="use",
            description="x" * 20, price=1, location="l", city="c", state="s", area=1,
            is_verified=True, verification_status="approved",
        )
        self.foreign = Property.objects.create(
            owner=self.other, title="Foreign", property_type="house", purpose="use",
            description="x" * 20, price=1, location="l", city="c", state="s", area=1,
            is_verified=True, verification_status="approved",
        )

    def test_start_assessment_for_own_property(self):
        self.client.force_authenticate(user=self.owner)
        r = self.client.post(
            "/api/security/assessments/", {"property_id": self.owned.id}, format="json"
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "requested")
        self.assertEqual(r.data["eligibility"], "pending")
        self.assertEqual(SecurityAssessment.objects.count(), 1)

    def test_cannot_start_assessment_for_someone_elses_property(self):
        self.client.force_authenticate(user=self.owner)
        r = self.client.post(
            "/api/security/assessments/", {"property_id": self.foreign.id}, format="json"
        )
        self.assertEqual(r.status_code, 400)
        self.assertEqual(SecurityAssessment.objects.count(), 0)

    def test_duplicate_open_assessment_blocked(self):
        self.client.force_authenticate(user=self.owner)
        self.client.post(
            "/api/security/assessments/", {"property_id": self.owned.id}, format="json"
        )
        r = self.client.post(
            "/api/security/assessments/", {"property_id": self.owned.id}, format="json"
        )
        self.assertEqual(r.status_code, 400)

    def test_assessment_list_and_detail_are_scoped(self):
        SecurityAssessment.objects.create(user=self.owner, property_id=self.owned.id)
        foreign = SecurityAssessment.objects.create(
            user=self.other, property_id=self.foreign.id
        )
        self.client.force_authenticate(user=self.owner)

        listing = self.client.get("/api/security/assessments/")
        self.assertEqual(len(listing.data["results"]
                             if isinstance(listing.data, dict) else listing.data), 1)

        r = self.client.get(f"/api/security/assessments/{foreign.id}/")
        self.assertEqual(r.status_code, 404)

    def test_eligible_properties_lists_only_my_properties(self):
        self.client.force_authenticate(user=self.owner)
        r = self.client.get("/api/security/eligible-properties/")
        self.assertEqual(r.status_code, 200)
        ids = {row["id"] for row in r.data}
        self.assertEqual(ids, {self.owned.id})
        row = r.data[0]
        self.assertTrue(row["eligible"])
        self.assertFalse(row["has_active_security"])

    def test_assessment_does_not_touch_property_verification_or_visibility(self):
        # Property Protection (assessment) is independent of both Property
        # Marketplace visibility (already public/unaffected either way) and
        # Property Verification state - starting an assessment must never
        # flip is_verified/verification_status.
        pending = Property.objects.create(
            owner=self.owner, title="Pending", property_type="plot", purpose="use",
            description="x" * 20, price=1, location="l", city="c", state="s", area=1,
            is_verified=False, verification_status="pending",
        )
        SecurityAssessment.objects.create(user=self.owner, property_id=pending.id)
        pending.refresh_from_db()
        self.assertFalse(pending.is_verified)
        self.assertEqual(pending.verification_status, "pending")
        # It's still publicly listed in the Marketplace either way.
        self.client.force_authenticate(user=None)
        r = self.client.get("/api/properties/properties/")
        self.assertIn(
            pending.id, {row["id"] for row in r.data["results"]}
        )
