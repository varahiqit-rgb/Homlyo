"""Profile / password / notification / PropertySecurity hardening tests."""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from properties.models import Property
from security.models import SecurityPlan
from security.selectors import protected_property_ids

from .models import Notification, PropertySecurity

EMAIL = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")


def make_user(email, mobile):
    return User.objects.create_user(
        username=email, email=email, mobile=mobile, password="OldPass!123xy", is_verified=True,
    )


def make_property(owner, title="Lake View"):
    return Property.objects.create(
        owner=owner, title=title, property_type="house", purpose="sale",
        description="d", price=100, location="l", city="Pune", state="MH", area=50,
    )


@override_settings(**EMAIL)
class ProfileHardeningTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("p@example.com", "+15551110000")
        self.client.force_authenticate(user=self.user)

    def test_email_cannot_be_changed_through_profile(self):
        r = self.client.patch("/api/dashboard/profile/", {"email": "evil@example.com"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "p@example.com")

    def test_mobile_cannot_be_changed_without_sms_verification(self):
        # A different number must go through /api/accounts/phone/ (SMS OTP);
        # posting the unchanged number with the rest of the form is fine.
        before = self.user.mobile
        for value in ("call me", "+919876543210"):
            r = self.client.patch("/api/dashboard/profile/", {"mobile_number": value}, format="json")
            self.assertEqual(r.status_code, 400, value)
        self.user.refresh_from_db()
        self.assertEqual(self.user.mobile, before)
        r = self.client.patch("/api/dashboard/profile/",
                              {"name": "Same Number", "mobile_number": before}, format="json")
        self.assertEqual(r.status_code, 200, r.data)

    def test_change_password_applies_full_password_policy(self):
        for weak in ("12345678901", "password12"):
            r = self.client.post("/api/dashboard/change-password/", {
                "old_password": "OldPass!123xy", "new_password": weak, "confirm_password": weak,
            }, format="json")
            self.assertEqual(r.status_code, 400, weak)
            self.assertIn("new_password", r.data.get("errors", {}))
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("OldPass!123xy"))


class NotificationReadAllTests(TestCase):
    def test_read_all_accepts_post_and_patch(self):
        client = APIClient()
        user = make_user("n@example.com", "+15551110001")
        client.force_authenticate(user=user)
        for method in ("post", "patch"):
            Notification.objects.create(user=user, title="t", message="m")
            r = getattr(client, method)("/api/dashboard/notifications/read-all/")
            self.assertEqual(r.status_code, 200, method)
            self.assertFalse(Notification.objects.filter(user=user, is_read=False).exists())


class PropertySecurityBypassTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("o@example.com", "+15551110002")
        self.other = make_user("x@example.com", "+15551110003")
        self.plan = SecurityPlan.objects.create(
            name="Basic", plan_type="basic", description="d", price=999, duration_months=1,
        )
        self.client.force_authenticate(user=self.user)

    def test_client_cannot_create_active_protection_without_paying(self):
        prop = make_property(self.user)
        r = self.client.post("/api/dashboard/my-security/create/", {
            "property_id": prop.id, "plan": self.plan.id, "status": "active",
            "start_date": "2026-01-01", "end_date": "2030-01-01",
        }, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        row = PropertySecurity.objects.get(pk=r.data["id"])
        self.assertEqual(row.status, "pending")
        self.assertIsNone(row.end_date)
        self.assertEqual(protected_property_ids(self.user), set())

    def test_cannot_create_for_someone_elses_or_unowned_property(self):
        for prop in (make_property(self.other, "Theirs"), make_property(None, "Legacy")):
            r = self.client.post("/api/dashboard/my-security/create/", {
                "property_id": prop.id, "plan": self.plan.id,
            }, format="json")
            self.assertEqual(r.status_code, 400, prop.title)
