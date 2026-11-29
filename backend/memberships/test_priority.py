"""Membership priority benefit: members first in the staff review queues."""

from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from properties.models import Property
from security.models import SecurityAssessment

from .models import MembershipPlan, UserMembership

_n = iter(range(10_000))


def make_user(email, role="user"):
    return User.objects.create_user(username=email, email=email, mobile=f"+1444{next(_n):07d}",
                                    password="x", is_verified=True, role=role)


def make_property(owner, title, status="pending"):
    return Property.objects.create(owner=owner, title=title, property_type="house", purpose="sale",
                                   description="d", price=1, location="l", city="c", state="s",
                                   area=1, verification_status=status)


def give_membership(user, **covers):
    plan = MembershipPlan.objects.create(name=f"P{next(_n)}", price=1, **covers)
    UserMembership.objects.create(user=user, plan=plan,
                                  expires_at=timezone.now() + timedelta(days=30))


class VerificationQueuePriorityTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.legal = make_user("legal-p@example.com", role="legal_expert")
        self.regular = make_user("regular@example.com")
        self.member = make_user("member@example.com")
        give_membership(self.member, covers_verification=True)
        self.old = make_property(self.regular, "Older listing")
        self.newer_member = make_property(self.member, "Member listing")
        make_property(self.regular, "Already approved", status="approved")

    def test_members_first_and_approved_excluded(self):
        self.client.force_authenticate(user=self.legal)
        rows = self.client.get("/api/properties/properties/?queue=verification").data["results"]
        self.assertEqual([r["title"] for r in rows], ["Member listing", "Older listing"])
        self.assertEqual([r["priority_review"] for r in rows], [True, False])

    def test_queue_is_reviewers_only_and_flag_hidden_elsewhere(self):
        self.client.force_authenticate(user=self.regular)
        self.assertEqual(self.client.get("/api/properties/properties/?queue=verification").status_code, 403)
        rows = self.client.get("/api/properties/properties/").data["results"]
        self.assertTrue(all("priority_review" not in r for r in rows))

    def test_other_service_membership_gives_no_priority(self):
        other = make_user("other-m@example.com")
        give_membership(other, covers_marketplace=True)
        make_property(other, "Marketplace member")
        self.client.force_authenticate(user=self.legal)
        rows = self.client.get("/api/properties/properties/?queue=verification").data["results"]
        flags = {r["title"]: r["priority_review"] for r in rows}
        self.assertFalse(flags["Marketplace member"])


class AssessmentQueuePriorityTests(TestCase):
    def test_protection_members_first(self):
        regular, member = make_user("r2@example.com"), make_user("m2@example.com")
        give_membership(member, covers_protection=True)
        SecurityAssessment.objects.create(user=member, property_id=make_property(member, "M").id)
        SecurityAssessment.objects.create(user=regular, property_id=make_property(regular, "R").id)
        client = APIClient()
        client.force_authenticate(user=make_user("sec-p@example.com", role="security_executive"))
        rows = client.get("/api/security/assessments/admin/").data["results"]
        self.assertEqual([r["priority"] for r in rows], [True, False])
        self.assertEqual(rows[0]["property"]["title"], "M")
