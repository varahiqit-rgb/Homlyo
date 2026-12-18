"""Verification roles, state machine, privacy of review data, document cap
and media cleanup."""

import io
import os
import shutil
import tempfile

from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import RequestFactory, TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from dashboard.models import SavedProperty
from security.models import SecurityAssessment

from . import views as property_views
from .models import Property, PropertyDocument

EMAIL = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
_counter = iter(range(10_000))


def make_user(email, role="user"):
    return User.objects.create_user(
        username=email, email=email, mobile=f"+1666{next(_counter):07d}",
        password="S3curePass!x9", is_verified=True, role=role,
    )


def make_property(owner, **extra):
    data = dict(
        owner=owner, title="Garden House", property_type="house", purpose="sale",
        description="d", price=100, location="l", city="Pune", state="MH", area=50,
        # A listing whose owner has requested verification (the model default
        # is not_requested); tests override it for other states.
        verification_status="pending",
    )
    data.update(extra)
    return Property.objects.create(**data)


def pdf_upload(name="deed.pdf"):
    return SimpleUploadedFile(name, b"%PDF-1.4\n%test\n", content_type="application/pdf")


class TempMediaMixin:
    def setUp(self):
        super().setUp()
        self._media = tempfile.mkdtemp()
        self._override = override_settings(MEDIA_ROOT=self._media)
        self._override.enable()

    def tearDown(self):
        self._override.disable()
        shutil.rmtree(self._media, ignore_errors=True)
        super().tearDown()


@override_settings(**EMAIL)
class VerificationRoleTests(TempMediaMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.owner = make_user("owner@example.com")
        self.legal = make_user("legal@example.com", role="legal_expert")
        self.sec = make_user("sec@example.com", role="security_executive")
        self.prop = make_property(self.owner)

    def _verify(self, user, action, reason=""):
        self.client.force_authenticate(user=user)
        return self.client.post(
            f"/api/properties/properties/{self.prop.id}/verify/",
            {"action": action, "reason": reason}, format="json",
        )

    def test_legal_expert_can_decide_verification(self):
        self.assertEqual(self._verify(self.legal, "approve").status_code, 200)
        self.prop.refresh_from_db()
        self.assertTrue(self.prop.is_verified)

    def test_security_executive_cannot_decide_or_read_documents(self):
        self.assertEqual(self._verify(self.sec, "approve").status_code, 403)
        doc = PropertyDocument.objects.create(property=self.prop, doc_type="ownership",
                                              file=pdf_upload())
        self.client.force_authenticate(user=self.sec)
        self.assertEqual(
            self.client.get(f"/api/properties/documents/{doc.id}/download/").status_code, 404
        )
        self.client.force_authenticate(user=self.legal)
        self.assertEqual(
            self.client.get(f"/api/properties/documents/{doc.id}/download/").status_code, 200
        )

    def test_invalid_transitions_are_rejected(self):
        self.assertEqual(self._verify(self.legal, "approve").status_code, 200)
        self.assertEqual(self._verify(self.legal, "approve").status_code, 400)
        self.assertEqual(self._verify(self.legal, "start_review").status_code, 400)
        # an approved badge can still be revoked
        self.assertEqual(self._verify(self.legal, "reject", "Forged deed").status_code, 200)
        self.prop.refresh_from_db()
        self.assertEqual(self.prop.verification_status, "rejected")
        self.assertEqual(self._verify(self.legal, "approve").status_code, 400)

    def test_review_details_hidden_from_other_users(self):
        self._verify(self.legal, "reject", "Missing tax receipt")
        stranger = make_user("stranger@example.com")
        self.client.force_authenticate(user=stranger)
        data = self.client.get(f"/api/properties/properties/{self.prop.id}/").data
        for field in ("rejection_reason", "verification_timeline", "document_summary"):
            self.assertNotIn(field, data)
        self.assertEqual(data["verification_status"], "rejected")

        self.client.force_authenticate(user=self.owner)
        data = self.client.get(f"/api/properties/properties/{self.prop.id}/").data
        self.assertEqual(data["rejection_reason"], "Missing tax receipt")

    def test_document_upload_cap(self):
        for _ in range(property_views.MAX_DOCUMENTS_PER_PROPERTY):
            PropertyDocument.objects.create(property=self.prop, doc_type="other", file=pdf_upload())
        self.client.force_authenticate(user=self.owner)
        r = self.client.post(
            f"/api/properties/properties/{self.prop.id}/documents/",
            {"doc_type": "other", "file": pdf_upload()}, format="multipart",
        )
        self.assertEqual(r.status_code, 400)


@override_settings(**EMAIL)
class AdminBulkActionTests(TestCase):
    def test_bulk_approve_notifies_and_skips_invalid_states(self):
        from django.contrib.admin.sites import site
        from django.contrib.messages.storage.fallback import FallbackStorage

        from dashboard.models import Notification

        owner = make_user("bulk@example.com")
        admin_user = User.objects.create_superuser(username="", email="boss@example.com",
                                                   password="x")
        pending = make_property(owner, title="Pending One")
        approved = make_property(owner, title="Already", verification_status="approved",
                                 is_verified=True)

        request = RequestFactory().post("/admin/")
        request.user = admin_user
        request.session = {}
        request._messages = FallbackStorage(request)

        model_admin = site._registry[Property]
        model_admin.approve_selected(request, Property.objects.filter(pk__in=[pending.pk, approved.pk]))

        pending.refresh_from_db()
        self.assertTrue(pending.is_verified)
        self.assertEqual(
            Notification.objects.filter(user=owner, title="Property approved").count(), 1
        )


class MediaCleanupTests(TempMediaMixin, TestCase):
    def test_deleting_property_removes_files_and_saved_references(self):
        owner = make_user("clean@example.com")
        fan = make_user("fan@example.com")
        prop = make_property(owner)
        doc = PropertyDocument.objects.create(property=prop, doc_type="ownership", file=pdf_upload())
        path = doc.file.name
        SavedProperty.objects.create(user=fan, property_id=prop.id)
        assessment = SecurityAssessment.objects.create(user=owner, property_id=prop.id)
        self.assertTrue(default_storage.exists(path))

        with self.captureOnCommitCallbacks(execute=True):
            prop.delete()

        self.assertFalse(default_storage.exists(path))
        self.assertFalse(SavedProperty.objects.filter(property_id=prop.id).exists())
        assessment.refresh_from_db()
        self.assertEqual(assessment.status, "cancelled")


@override_settings(DEBUG=True)
class PrivateMediaServingTests(TempMediaMixin, TestCase):
    def test_dev_media_view_never_serves_verification_documents(self):
        from django.http import Http404

        from config.urls import serve_public_media

        default_storage.save("property_documents/2026/10/secret.pdf", io.BytesIO(b"%PDF-1.4"))
        default_storage.save("properties/2026/10/photo.jpg", io.BytesIO(b"jpg"))
        request = RequestFactory().get("/media/x")
        with self.assertRaises(Http404):
            serve_public_media(request, "property_documents/2026/10/secret.pdf",
                               document_root=self._media)
        response = serve_public_media(request, "properties/2026/10/photo.jpg",
                                      document_root=self._media)
        self.assertEqual(response.status_code, 200)

    def test_dev_media_view_refuses_disguised_private_paths(self):
        from django.http import Http404

        from config.urls import serve_public_media

        default_storage.save("property_documents/2026/10/secret.pdf", io.BytesIO(b"%PDF-1.4"))
        default_storage.save("visit_photos/2026/10/inside.jpg", io.BytesIO(b"jpg"))
        default_storage.save("properties/2026/10/photo.jpg", io.BytesIO(b"jpg"))
        request = RequestFactory().get("/media/x")
        disguised = [
            "./property_documents/2026/10/secret.pdf",
            "properties/../property_documents/2026/10/secret.pdf",
            "properties/2026/../../property_documents/2026/10/secret.pdf",
            "//property_documents/2026/10/secret.pdf",
            "property_documents/./2026/10/secret.pdf",
            "properties\\..\\visit_photos/2026/10/inside.jpg",
        ]
        if os.path.normcase("A") == os.path.normcase("a"):  # case-insensitive file system
            disguised += ["PROPERTY_DOCUMENTS/2026/10/secret.pdf", "Visit_Photos/2026/10/inside.jpg"]
        for path in disguised:
            with self.subTest(path=path), self.assertRaises(Http404):
                serve_public_media(request, path, document_root=self._media)
        response = serve_public_media(request, "./properties/2026/10/photo.jpg", document_root=self._media)
        self.assertEqual(response.status_code, 200)
