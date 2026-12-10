"""Verification module: private documents, timeline, discovery filters,
resubmission and the new admin transitions.
"""
import io
import shutil
import tempfile

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from .models import Property, PropertyDocument

# Write uploaded files into a throwaway dir so tests never touch real media.
_TMP_MEDIA = tempfile.mkdtemp(prefix="homlyo-test-media-")

EMAIL_OVERRIDE = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    MEDIA_ROOT=_TMP_MEDIA,
)

LIST_URL = "/api/properties/properties/"


def make_user(email, role="user"):
    return User.objects.create_user(
        username=email, email=email,
        mobile=email.replace("@", "").replace(".", "")[:14],
        password="S3curePass!x9", is_verified=True, role=role,
    )


def a_property(owner, **overrides):
    data = dict(
        owner=owner, title="Doc Test Home", property_type="house", purpose="use",
        description="x" * 20, price=1000000, location="MG Road", city="Guntur",
        state="Andhra Pradesh", area=1200, is_verified=False,
        verification_status="pending",
    )
    data.update(overrides)
    return Property.objects.create(**data)


def a_pdf(name="deed.pdf"):
    buf = io.BytesIO(b"%PDF-1.4\n% test document\n%%EOF")
    buf.name = name
    return buf


def tearDownModule():
    shutil.rmtree(_TMP_MEDIA, ignore_errors=True)


@override_settings(**EMAIL_OVERRIDE)
class DocumentPrivacyTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("owner-d@example.com")
        self.stranger = make_user("stranger-d@example.com")
        self.admin = make_user("admin-d@example.com", role="admin")
        self.prop = a_property(self.owner)

    def _upload(self, user):
        self.client.force_authenticate(user=user)
        return self.client.post(
            f"{LIST_URL}{self.prop.id}/documents/",
            {"doc_type": "ownership", "file": a_pdf()},
            format="multipart",
        )

    def test_owner_can_upload_and_list_documents(self):
        r = self._upload(self.owner)
        self.assertEqual(r.status_code, 201, r.data)
        self.client.force_authenticate(user=self.owner)
        listing = self.client.get(f"{LIST_URL}{self.prop.id}/documents/")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.data), 1)
        # The raw media path is never exposed - only the authenticated URL.
        self.assertIn("/api/properties/documents/", listing.data[0]["download_url"])
        self.assertNotIn("file", listing.data[0])

    def test_stranger_cannot_list_or_upload_documents(self):
        self._upload(self.owner)
        self.client.force_authenticate(user=self.stranger)
        self.assertEqual(
            self.client.get(f"{LIST_URL}{self.prop.id}/documents/").status_code, 404
        )
        self.assertEqual(
            self.client.post(
                f"{LIST_URL}{self.prop.id}/documents/",
                {"doc_type": "ownership", "file": a_pdf()}, format="multipart",
            ).status_code, 404,
        )

    def test_stranger_cannot_download_document(self):
        self._upload(self.owner)
        doc = PropertyDocument.objects.get()
        url = f"/api/properties/documents/{doc.id}/download/"

        self.client.force_authenticate(user=self.stranger)
        self.assertEqual(self.client.get(url).status_code, 404)

        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self.client.get(url).status_code, 200)

        self.client.force_authenticate(user=self.admin)
        self.assertEqual(self.client.get(url).status_code, 200)

    def test_documents_not_included_for_other_users_on_detail(self):
        self._upload(self.owner)
        self.client.force_authenticate(user=self.stranger)
        # Property Marketplace: a stranger CAN retrieve an unverified
        # listing's detail (it's publicly listed) - but never its documents.
        r = self.client.get(f"{LIST_URL}{self.prop.id}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["documents"], [])

        self.prop.is_verified = True
        self.prop.verification_status = "approved"
        self.prop.save()
        r = self.client.get(f"{LIST_URL}{self.prop.id}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["documents"], [])

    def test_disguised_executable_document_rejected(self):
        self.client.force_authenticate(user=self.owner)
        bad = io.BytesIO(b"MZ\x90 this is not a pdf")
        bad.name = "evil.pdf"
        r = self.client.post(
            f"{LIST_URL}{self.prop.id}/documents/",
            {"doc_type": "ownership", "file": bad}, format="multipart",
        )
        self.assertEqual(r.status_code, 400)


@override_settings(**EMAIL_OVERRIDE)
class VerificationTimelineTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("owner-t@example.com")
        self.admin = make_user("admin-t@example.com", role="admin")
        self.prop = a_property(self.owner)

    def _timeline_states(self):
        self.prop.refresh_from_db()
        return [s["state"] for s in self.prop.verification_timeline()]

    def test_timeline_progresses_with_status(self):
        # Fresh submission: only step 1 done, step 2 current.
        self.assertEqual(self._timeline_states()[:2], ["completed", "current"])

        self.prop.verification_status = "in_review"
        self.prop.save()
        states = self._timeline_states()
        self.assertEqual(states[2], "completed")   # verification in progress
        self.assertEqual(states[3], "current")     # admin review

        self.prop.verification_status = "approved"
        self.prop.is_verified = True
        self.prop.save()
        self.assertTrue(all(s == "completed" for s in self._timeline_states()))

    def test_timeline_marks_rejection(self):
        self.prop.verification_status = "rejected"
        self.prop.save()
        self.assertEqual(self._timeline_states()[-1], "rejected")

    def test_admin_documents_received_transition(self):
        self.client.force_authenticate(user=self.owner)
        self.client.post(
            f"{LIST_URL}{self.prop.id}/documents/",
            {"doc_type": "ownership", "file": a_pdf()}, format="multipart",
        )
        self.client.force_authenticate(user=self.admin)
        r = self.client.post(
            f"{LIST_URL}{self.prop.id}/verify/",
            {"action": "documents_received"}, format="json",
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            PropertyDocument.objects.get(property=self.prop).status, "received"
        )
        self.prop.refresh_from_db()
        self.assertEqual(self.prop.verification_status, "in_review")

    def test_request_correction_bounces_to_owner_without_deleting(self):
        self.client.force_authenticate(user=self.owner)
        self.client.post(
            f"{LIST_URL}{self.prop.id}/documents/",
            {"doc_type": "ownership", "file": a_pdf()}, format="multipart",
        )
        self.client.force_authenticate(user=self.admin)
        r = self.client.post(
            f"{LIST_URL}{self.prop.id}/verify/",
            {"action": "request_correction", "reason": "Deed page 2 missing"},
            format="json",
        )
        self.assertEqual(r.status_code, 200)
        self.prop.refresh_from_db()
        self.assertEqual(self.prop.verification_status, "rejected")
        self.assertFalse(self.prop.is_verified)
        self.assertEqual(
            PropertyDocument.objects.get(property=self.prop).status, "needs_correction"
        )

    def test_request_correction_requires_reason(self):
        self.client.force_authenticate(user=self.admin)
        r = self.client.post(
            f"{LIST_URL}{self.prop.id}/verify/",
            {"action": "request_correction"}, format="json",
        )
        self.assertEqual(r.status_code, 400)

    def test_owner_resubmit_after_rejection(self):
        self.client.force_authenticate(user=self.owner)
        self.client.post(
            f"{LIST_URL}{self.prop.id}/documents/",
            {"doc_type": "ownership", "file": a_pdf()}, format="multipart",
        )
        self.prop.verification_status = "rejected"
        self.prop.rejection_reason = "blurry"
        self.prop.save()

        r = self.client.post(f"{LIST_URL}{self.prop.id}/submit/", {}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.prop.refresh_from_db()
        self.assertEqual(self.prop.verification_status, "pending")
        self.assertEqual(self.prop.rejection_reason, "")

    def test_resubmit_blocked_without_documents(self):
        self.client.force_authenticate(user=self.owner)
        self.prop.verification_status = "rejected"
        self.prop.save()
        r = self.client.post(f"{LIST_URL}{self.prop.id}/submit/", {}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_only_admin_can_review_a_document(self):
        self.client.force_authenticate(user=self.owner)
        self.client.post(
            f"{LIST_URL}{self.prop.id}/documents/",
            {"doc_type": "ownership", "file": a_pdf()}, format="multipart",
        )
        doc = PropertyDocument.objects.get()
        review_url = f"{LIST_URL}{self.prop.id}/documents/{doc.id}/review/"

        r = self.client.patch(review_url, {"status": "verified"}, format="json")
        self.assertEqual(r.status_code, 403)

        self.client.force_authenticate(user=self.admin)
        r = self.client.patch(
            review_url, {"status": "verified", "reviewer_note": "ok"}, format="json"
        )
        self.assertEqual(r.status_code, 200)
        doc.refresh_from_db()
        self.assertEqual(doc.status, "verified")
        self.assertIsNotNone(doc.reviewed_at)


@override_settings(**EMAIL_OVERRIDE)
class DiscoveryFilterTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("owner-f@example.com")
        common = dict(
            owner=self.owner, description="x" * 20, area=1000, price=2000000,
            is_verified=True, verification_status="approved",
        )
        Property.objects.create(
            title="Rent Flat Guntur", property_type="apartment", purpose="rent",
            location="Brodipet", city="Guntur", state="AP", **common,
        )
        Property.objects.create(
            title="Sale Villa Vizag", property_type="villa", purpose="sale",
            location="Beach Road", city="Visakhapatnam", state="AP", **common,
        )
        Property.objects.create(
            title="Use Plot Guntur", property_type="plot", purpose="use",
            location="Amaravati Road", city="Guntur", state="AP", **common,
        )

    def test_filter_by_purpose_use(self):
        r = self.client.get(f"{LIST_URL}?purpose=use")
        titles = {row["title"] for row in r.data["results"]}
        self.assertEqual(titles, {"Use Plot Guntur"})
        self.assertEqual(r.data["results"][0]["purpose_display"], "Use")

    def test_filter_by_location(self):
        r = self.client.get(f"{LIST_URL}?location=guntur")
        titles = {row["title"] for row in r.data["results"]}
        self.assertEqual(titles, {"Rent Flat Guntur", "Use Plot Guntur"})

    def test_search_query(self):
        r = self.client.get(f"{LIST_URL}?q=villa")
        titles = {row["title"] for row in r.data["results"]}
        self.assertEqual(titles, {"Sale Villa Vizag"})

    def test_pending_listing_is_publicly_visible_and_filterable(self):
        # Property Marketplace: a pending-verification listing is publicly
        # visible immediately (no admin approval gate), and the
        # verification_status filter narrows correctly within that always-
        # visible set - it never widens or hides anything on its own.
        Property.objects.create(
            owner=self.owner, title="Unverified Plot Guntur", property_type="plot",
            purpose="sale", description="x" * 20, area=1, price=1, location="l",
            city="Guntur", state="AP", is_verified=False,
            verification_status="pending",
        )
        r = self.client.get(f"{LIST_URL}?verification_status=pending&location=guntur")
        titles = {row["title"] for row in r.data["results"]}
        self.assertEqual(titles, {"Unverified Plot Guntur"})

        r = self.client.get(f"{LIST_URL}?location=guntur")
        titles = {row["title"] for row in r.data["results"]}
        self.assertEqual(titles, {"Rent Flat Guntur", "Use Plot Guntur", "Unverified Plot Guntur"})


@override_settings(**EMAIL_OVERRIDE)
class AadhaarPrivacyTests(TestCase):
    """Owner Identity Proof: only the last 4 Aadhaar digits ever exist
    server-side; they're writable/readable by the owner only.
    """

    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("aad-owner@example.com")
        self.stranger = make_user("aad-stranger@example.com")
        self.prop = Property.objects.create(
            owner=self.owner, title="Aadhaar Test Villa", property_type="villa",
            purpose="sale", description="x" * 20, price=1, location="l",
            city="c", state="s", area=1,
        )

    def test_rejects_non_four_digit_value(self):
        self.client.force_authenticate(user=self.owner)
        for bad in ("12345", "12a4", "123", ""):
            r = self.client.patch(
                f"{LIST_URL}{self.prop.id}/", {"aadhaar_last4": bad}, format="json"
            )
            if bad == "":
                # Blank is allowed (field is optional) - only non-blank,
                # non-4-digit values are rejected.
                self.assertEqual(r.status_code, 200, r.data)
            else:
                self.assertEqual(r.status_code, 400, r.data)

    def test_owner_can_set_and_see_masked_value_only(self):
        self.client.force_authenticate(user=self.owner)
        r = self.client.patch(
            f"{LIST_URL}{self.prop.id}/", {"aadhaar_last4": "4821"}, format="json"
        )
        self.assertEqual(r.status_code, 200, r.data)
        # The full field is write-only - never echoed back, even to the owner.
        self.assertNotIn("aadhaar_last4", r.data)
        self.assertEqual(r.data["masked_aadhaar"], "•••• 4821")

        v = self.client.get(f"/api/properties/properties/{self.prop.id}/verification/")
        self.assertEqual(v.data["masked_aadhaar"], "•••• 4821")

    def test_stranger_never_sees_masked_value(self):
        self.prop.aadhaar_last4 = "4821"
        self.prop.save(update_fields=["aadhaar_last4"])

        self.client.force_authenticate(user=self.stranger)
        r = self.client.get(f"{LIST_URL}{self.prop.id}/")
        # The field is omitted for strangers (older builds sent it blank).
        self.assertFalse(r.data.get("masked_aadhaar"))
        self.assertNotIn("4821", str(r.data))

    def test_preview_endpoint_never_includes_aadhaar(self):
        self.prop.aadhaar_last4 = "4821"
        self.prop.save(update_fields=["aadhaar_last4"])

        self.client.force_authenticate(user=None)
        r = self.client.get(f"{LIST_URL}preview/")
        row = next(x for x in r.data if x["id"] == self.prop.id)
        self.assertNotIn("aadhaar_last4", row)
        self.assertNotIn("masked_aadhaar", row)

    def test_full_aadhaar_number_is_never_stored(self):
        # There is no field capable of storing more than 4 characters -
        # this is a structural guarantee, not just a runtime check.
        field = Property._meta.get_field("aadhaar_last4")
        self.assertEqual(field.max_length, 4)
