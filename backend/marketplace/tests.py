import tempfile
from datetime import timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from dashboard.models import Notification
from marketplace.models import CallbackRequest, ProfessionalProfile

MEDIA = tempfile.mkdtemp(prefix="homlyo-mkt-media-")
PDF = b"%PDF-1.4 test document"


def make_user(email, role="user"):
    return User.objects.create_user(username=email, email=email, password="x-Strong-Pass-1",
                                    name=email.split("@")[0].title(), role=role, is_verified=True)


@override_settings(MEDIA_ROOT=MEDIA)
class ProfessionalTests(TestCase):
    def setUp(self):
        self.user = make_user("agent@example.com")
        self.other = make_user("other@example.com")
        self.admin = make_user("admin@example.com", role="admin")
        self.c = APIClient()
        self.c.force_authenticate(self.user)
        self.a = APIClient()
        self.a.force_authenticate(self.admin)

    def apply(self, **kw):
        data = {"kind": "agent", "display_name": "Sharma Realty", "city": "Pune",
                "rera_number": " p52100012345 ", **kw}
        return self.c.post("/api/marketplace/professional/", data, format="json")

    def upload(self, client=None):
        f = SimpleUploadedFile("rera.pdf", PDF, content_type="application/pdf")
        return (client or self.c).post("/api/marketplace/professional/documents/",
                                       {"doc_type": "rera_certificate", "file": f}, format="multipart")

    def test_apply_upload_verify_flow(self):
        self.assertIsNone(self.c.get("/api/marketplace/professional/").data["profile"])
        r = self.apply()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "pending")
        self.assertEqual(r.data["rera_number"], "P52100012345")
        self.assertEqual(self.apply().status_code, 400)  # one profile per user
        pid = r.data["id"]
        # Admin cannot verify without documents.
        self.assertEqual(self.a.post(f"/api/marketplace/admin/professionals/{pid}/",
                                     {"action": "verify"}, format="json").status_code, 400)
        d = self.upload()
        self.assertEqual(d.status_code, 201, d.data)
        self.assertNotIn("file", d.data)
        r = self.a.post(f"/api/marketplace/admin/professionals/{pid}/", {"action": "verify"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "verified")
        self.assertTrue(Notification.objects.filter(user=self.user, title__icontains="verified").exists())
        # Public profile only once verified, without e-mail.
        pub = APIClient().get(f"/api/marketplace/professionals/{pid}/")
        self.assertEqual(pub.status_code, 200)
        self.assertNotIn("email", str(pub.data))
        # Changing a reviewed field sends it back for review.
        r = self.c.patch("/api/marketplace/professional/", {"display_name": "Sharma Homes"}, format="json")
        self.assertEqual(r.data["status"], "pending")
        self.assertEqual(APIClient().get(f"/api/marketplace/professionals/{pid}/").status_code, 404)
        # About text alone does not.
        ProfessionalProfile.objects.filter(pk=pid).update(status="verified")
        r = self.c.patch("/api/marketplace/professional/", {"about": "Twenty years in Pune."}, format="json")
        self.assertEqual(r.data["status"], "verified")

    def test_user_cannot_self_verify_and_builder_needs_company(self):
        r = self.apply(status="verified")
        self.assertEqual(r.data["status"], "pending")
        other = APIClient()
        other.force_authenticate(self.other)
        r = other.post("/api/marketplace/professional/",
                       {"kind": "builder", "display_name": "Big Builder", "city": "Pune"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_document_download_is_private(self):
        self.apply()
        doc_id = self.upload().data["id"]
        url = f"/api/marketplace/professional/documents/{doc_id}/download/"
        self.assertEqual(self.c.get(url).status_code, 200)
        self.assertEqual(self.a.get(url).status_code, 200)
        o = APIClient()
        o.force_authenticate(self.other)
        self.assertEqual(o.get(url).status_code, 404)
        self.assertEqual(APIClient().get(url).status_code, 401)

    def test_reject_requires_note_and_non_admin_blocked(self):
        pid = self.apply().data["id"]
        self.assertEqual(self.a.post(f"/api/marketplace/admin/professionals/{pid}/",
                                     {"action": "reject"}, format="json").status_code, 400)
        self.assertEqual(self.c.post(f"/api/marketplace/admin/professionals/{pid}/",
                                     {"action": "verify"}, format="json").status_code, 403)
        self.assertEqual(self.c.get("/api/marketplace/admin/professionals/").status_code, 403)

    def test_staff_cannot_apply(self):
        legal = make_user("legal@example.com", role="legal_expert")
        c = APIClient()
        c.force_authenticate(legal)
        r = c.post("/api/marketplace/professional/",
                   {"kind": "agent", "display_name": "Legal Person", "city": "Pune"}, format="json")
        self.assertEqual(r.status_code, 400)


class CallbackTests(TestCase):
    def setUp(self):
        self.user = make_user("buyer@example.com")
        self.admin = make_user("admin@example.com", role="admin")
        self.c = APIClient()
        self.c.force_authenticate(self.user)
        self.day = (timezone.localdate() + timedelta(days=1)).isoformat()

    def ask(self, **kw):
        data = {"topic": "buying", "phone": "+91 98765 43210", "preferred_date": self.day,
                "preferred_slot": "evening", **kw}
        return self.c.post("/api/marketplace/callbacks/", data, format="json")

    def test_request_limit_cancel_and_admin_schedule(self):
        r = self.ask()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["phone"], "+919876543210")
        self.ask()
        self.ask()
        self.assertEqual(self.ask().status_code, 400)  # max 3 active
        cid = r.data["id"]
        self.assertEqual(self.c.post(f"/api/marketplace/callbacks/{cid}/cancel/").data["status"], "cancelled")
        a = APIClient()
        a.force_authenticate(self.admin)
        other = CallbackRequest.objects.exclude(pk=cid).first()
        r = a.patch(f"/api/marketplace/admin/callbacks/{other.id}/", {"status": "scheduled"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(Notification.objects.filter(user=self.user, title="Callback scheduled").exists())

    def test_validation_and_privacy(self):
        self.assertEqual(self.ask(phone="12").status_code, 400)
        past = (timezone.localdate() - timedelta(days=1)).isoformat()
        self.assertEqual(self.ask(preferred_date=past).status_code, 400)
        self.ask()
        other = make_user("x@example.com")
        c = APIClient()
        c.force_authenticate(other)
        self.assertEqual(c.get("/api/marketplace/callbacks/").data["count"], 0)
        self.assertEqual(c.get("/api/marketplace/admin/callbacks/").status_code, 403)
