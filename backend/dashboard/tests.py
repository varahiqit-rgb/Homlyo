from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User

EMAIL_OVERRIDE = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")


def make_user(email, role="user"):
    return User.objects.create_user(
        username=email, email=email, mobile=email.replace("@", "")[:14],
        password="OldPass!123xy", is_verified=True, role=role,
    )


@override_settings(**EMAIL_OVERRIDE)
class ProfileSecurityTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("p@example.com")
        self.client.force_authenticate(user=self.user)

    def test_profile_cannot_escalate_role_or_verification(self):
        r = self.client.put(
            "/api/dashboard/profile/",
            {"name": "New Name", "email": "p@example.com",
             "role": "admin", "is_verified": True, "phone_verified": True},
            format="json",
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.role, "user")
        self.assertFalse(self.user.phone_verified)

    def test_profile_change_emails_user(self):
        from django.core import mail
        self.client.put(
            "/api/dashboard/profile/",
            {"name": "Changed", "email": "p@example.com"},
            format="json",
        )
        self.assertTrue(any("profile" in m.subject.lower() for m in mail.outbox))

    def test_change_password_requires_current_password(self):
        r = self.client.post(
            "/api/dashboard/change-password/",
            {"old_password": "WRONG", "new_password": "BrandNew!987zz",
             "confirm_password": "BrandNew!987zz"},
            format="json",
        )
        self.assertEqual(r.status_code, 400)

    def test_change_password_success_emails_and_revokes_tokens(self):
        from django.core import mail
        from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken

        # establish an outstanding refresh token
        tokens = APIClient().post(
            "/api/accounts/login/",
            {"email": "p@example.com", "password": "OldPass!123xy"}, format="json",
        ).data
        refresh = tokens["refresh"]

        r = self.client.post(
            "/api/dashboard/change-password/",
            {"old_password": "OldPass!123xy", "new_password": "BrandNew!987zz",
             "confirm_password": "BrandNew!987zz"},
            format="json",
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(any("password" in m.subject.lower() for m in mail.outbox))

        # old refresh token no longer works
        r2 = APIClient().post("/api/accounts/token/refresh/", {"refresh": refresh}, format="json")
        self.assertEqual(r2.status_code, 401)
        self.assertTrue(BlacklistedToken.objects.exists())

    def test_notifications_are_scoped(self):
        from dashboard.models import Notification
        other = make_user("q@example.com")
        Notification.objects.create(user=other, title="secret", message="x",
                                    notification_type="system")
        Notification.objects.create(user=self.user, title="mine", message="x",
                                    notification_type="system")
        r = self.client.get("/api/dashboard/notifications/")
        self.assertEqual(r.status_code, 200)
        titles = {row["title"] for row in r.data.get("results", r.data)}
        self.assertIn("mine", titles)
        self.assertNotIn("secret", titles)


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    EMAIL_SUPPORT_ADDRESS="support@homlyo.test",
)
class EnquiryTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def _payload(self, **over):
        data = {
            "full_name": "Jane Buyer",
            "phone": "9876543210",
            "email": "jane@example.com",
            "interest": "property_security",
            "message": "Please call me about a security plan.",
        }
        data.update(over)
        return data

    def test_public_enquiry_is_stored_and_emails_support_only(self):
        from django.core import mail
        from dashboard.models import Enquiry

        r = self.client.post("/api/dashboard/enquiries/", self._payload(), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(Enquiry.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)
        # notification goes to the support inbox, never the submitter
        self.assertEqual(mail.outbox[0].to, ["support@homlyo.test"])

    def test_enquiry_requires_no_auth(self):
        self.client.force_authenticate(user=None)
        r = self.client.post("/api/dashboard/enquiries/", self._payload(), format="json")
        self.assertEqual(r.status_code, 201)

    def test_enquiry_validates_input(self):
        r = self.client.post(
            "/api/dashboard/enquiries/",
            self._payload(full_name="", phone="12", interest="bogus"),
            format="json",
        )
        self.assertEqual(r.status_code, 400)

    def test_enquiry_response_is_neutral_and_leaks_nothing(self):
        r = self.client.post("/api/dashboard/enquiries/", self._payload(), format="json")
        self.assertNotIn("id", r.data)
        self.assertIn("detail", r.data)
