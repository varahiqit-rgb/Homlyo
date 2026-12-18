import io

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from .models import Property

EMAIL_OVERRIDE = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")

LIST_URL = "/api/properties/properties/"


def make_user(email, role="user", verified=True):
    return User.objects.create_user(
        username=email, email=email, mobile=email.replace("@", "").replace(".", "")[:14],
        password="S3curePass!x9", is_verified=verified, role=role,
    )


def property_payload(**overrides):
    data = {
        "title": "Sunrise Apartment",
        "property_type": "apartment",
        "purpose": "sale",
        "description": "A nice place to live with lots of light.",
        "price": "5000000.00",
        "location": "MG Road",
        "city": "Bengaluru",
        "state": "Karnataka",
        "bedrooms": 2,
        "bathrooms": 2,
        "area": "1200.00",
    }
    data.update(overrides)
    return data


@override_settings(**EMAIL_OVERRIDE)
class PropertyAccessTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("owner@example.com")
        self.other = make_user("other@example.com")
        self.admin = make_user("admin@example.com", role="admin")

        self.verified = Property.objects.create(
            owner=self.owner, title="Verified Villa", property_type="villa",
            purpose="sale", description="x" * 20, price=1, location="l", city="c",
            state="s", area=1, is_verified=True, verification_status="approved",
        )
        self.unverified = Property.objects.create(
            owner=self.owner, title="Pending Plot", property_type="plot",
            purpose="sale", description="x" * 20, price=1, location="l", city="c",
            state="s", area=1, is_verified=False,
            # The owner has requested verification (new rows default to not_requested).
            verification_status="pending",
        )

    def auth(self, user):
        self.client.force_authenticate(user=user)

    def test_anonymous_sees_all_listed_properties(self):
        # Property Marketplace: listing visibility is independent of legal
        # verification. Both a verified and an unverified property are
        # publicly visible immediately.
        self.client.force_authenticate(user=None)
        resp = self.client.get(LIST_URL)
        self.assertEqual(resp.status_code, 200)
        ids = {row["id"] for row in resp.data["results"]}
        self.assertIn(self.verified.id, ids)
        self.assertIn(self.unverified.id, ids)

    def test_anonymous_cannot_create(self):
        self.client.force_authenticate(user=None)
        resp = self.client.post(LIST_URL, property_payload(), format="json")
        self.assertEqual(resp.status_code, 401)

    def test_authenticated_create_sets_owner_and_stays_unverified(self):
        self.auth(self.other)
        resp = self.client.post(
            LIST_URL,
            property_payload(is_verified=True, owner=self.admin.id, verification_status="approved"),
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.data)
        obj = Property.objects.get(id=resp.data["id"])
        self.assertEqual(obj.owner, self.other)      # mass-assignment ignored
        self.assertFalse(obj.is_verified)            # cannot self-verify
        self.assertEqual(obj.verification_status, "not_requested")  # opt-in (Phase 4)

    def test_non_owner_cannot_update_or_delete(self):
        self.auth(self.other)
        r1 = self.client.patch(f"{LIST_URL}{self.verified.id}/", {"title": "Hacked"}, format="json")
        r2 = self.client.delete(f"{LIST_URL}{self.verified.id}/")
        self.assertIn(r1.status_code, (403, 404))
        self.assertIn(r2.status_code, (403, 404))
        self.verified.refresh_from_db()
        self.assertEqual(self.verified.title, "Verified Villa")

    def test_owner_can_update_own(self):
        self.auth(self.owner)
        r = self.client.patch(
            f"{LIST_URL}{self.unverified.id}/", {"title": "Renamed Plot"}, format="json"
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.unverified.refresh_from_db()
        self.assertEqual(self.unverified.title, "Renamed Plot")

    def test_owner_cannot_flip_is_verified_via_update(self):
        self.auth(self.owner)
        r = self.client.patch(
            f"{LIST_URL}{self.unverified.id}/", {"is_verified": True}, format="json"
        )
        self.assertEqual(r.status_code, 200)
        self.unverified.refresh_from_db()
        self.assertFalse(self.unverified.is_verified)

    def test_only_admin_can_verify(self):
        url = f"{LIST_URL}{self.unverified.id}/verify/"
        self.auth(self.other)
        self.assertIn(self.client.post(url, {"action": "approve"}, format="json").status_code, (403, 404))
        self.auth(self.admin)
        r = self.client.post(url, {"action": "approve"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.unverified.refresh_from_db()
        self.assertTrue(self.unverified.is_verified)

    def test_reject_requires_reason_and_emails_owner(self):
        from django.core import mail
        self.auth(self.admin)
        url = f"{LIST_URL}{self.unverified.id}/verify/"
        self.assertEqual(
            self.client.post(url, {"action": "reject"}, format="json").status_code, 400
        )
        r = self.client.post(url, {"action": "reject", "reason": "Blurry documents"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(any("not approved" in m.subject.lower() or "update needed" in m.subject.lower()
                            for m in mail.outbox))


@override_settings(**EMAIL_OVERRIDE)
class PropertyImageUploadTests(TestCase):
    def setUp(self):
        # Uploads (and their AVIF/WebP variants) go to a throw-away folder,
        # never the real backend/media.
        import shutil
        import tempfile

        media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        override = override_settings(MEDIA_ROOT=media)
        override.enable()
        self.addCleanup(override.disable)
        self.client = APIClient()
        self.user = make_user("uploader@example.com")
        self.client.force_authenticate(user=self.user)

    def _png(self, size=(10, 10)):
        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGB", size, "blue").save(buf, format="PNG")
        buf.seek(0)
        buf.name = "pic.png"
        return buf

    def test_rejects_disguised_executable(self):
        bad = io.BytesIO(b"MZ\x90\x00 this is not an image")
        bad.name = "evil.png"
        resp = self.client.post(
            LIST_URL, {**property_payload(), "image": bad}, format="multipart"
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("image", str(resp.data).lower())

    def test_rejects_wrong_extension(self):
        img = self._png()
        img.name = "pic.gif"
        resp = self.client.post(
            LIST_URL, {**property_payload(), "image": img}, format="multipart"
        )
        self.assertEqual(resp.status_code, 400)

    def test_accepts_valid_png_and_stores_safe_name(self):
        resp = self.client.post(
            LIST_URL, {**property_payload(), "image": self._png()}, format="multipart"
        )
        self.assertEqual(resp.status_code, 201, resp.data)
        obj = Property.objects.get(id=resp.data["id"])
        self.assertTrue(obj.image.name.startswith("properties/"))
        self.assertNotIn("pic.png", obj.image.name)
        obj.image.delete(save=False)

    @override_settings(DATA_UPLOAD_MAX_MEMORY_SIZE=10 * 1024 * 1024)
    def test_rejects_oversized_image(self):
        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGB", (4000, 4000), "red").save(buf, format="PNG")
        # pad to > 5MB
        buf.write(b"\0" * (5 * 1024 * 1024))
        buf.seek(0)
        buf.name = "big.png"
        resp = self.client.post(
            LIST_URL, {**property_payload(), "image": buf}, format="multipart"
        )
        self.assertEqual(resp.status_code, 400)


@override_settings(**EMAIL_OVERRIDE)
class PropertyPostingEntitlementTests(TestCase):
    """Property Marketplace: 5 free listings, then a membership is required.

    Enforced server-side in PropertyViewSet.create via
    PropertyPostingEntitlementService - these tests call the API directly,
    never the service function, so a client bypass attempt is exactly what's
    being tested.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = make_user("poster@example.com")
        self.client.force_authenticate(user=self.user)

    def _post(self, n=1):
        last = None
        for i in range(n):
            last = self.client.post(
                LIST_URL, property_payload(title=f"Listing {i}"), format="json"
            )
        return last

    def test_first_five_listings_succeed_without_membership(self):
        for i in range(5):
            r = self.client.post(
                LIST_URL, property_payload(title=f"Listing {i}"), format="json"
            )
            self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(Property.objects.filter(owner=self.user).count(), 5)

    def test_sixth_listing_blocked_without_membership(self):
        self._post(5)
        r = self.client.post(LIST_URL, property_payload(title="Sixth"), format="json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(Property.objects.filter(owner=self.user).count(), 5)

    def test_sixth_listing_succeeds_with_eligible_membership(self):
        from memberships.models import MembershipPlan, UserMembership
        from django.utils import timezone
        from datetime import timedelta

        self._post(5)
        plan = MembershipPlan.objects.create(
            name="Marketplace Plus", price=499, duration_months=1, covers_marketplace=True,
        )
        UserMembership.objects.create(
            user=self.user, plan=plan, status="active",
            expires_at=timezone.now() + timedelta(days=30),
        )
        r = self.client.post(LIST_URL, property_payload(title="Sixth"), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(Property.objects.filter(owner=self.user).count(), 6)

    def test_membership_covering_a_different_service_does_not_unlock_listings(self):
        from memberships.models import MembershipPlan, UserMembership
        from django.utils import timezone
        from datetime import timedelta

        self._post(5)
        plan = MembershipPlan.objects.create(
            name="Verification Only", price=199, duration_months=1, covers_verification=True,
        )
        UserMembership.objects.create(
            user=self.user, plan=plan, status="active",
            expires_at=timezone.now() + timedelta(days=30),
        )
        r = self.client.post(LIST_URL, property_payload(title="Sixth"), format="json")
        self.assertEqual(r.status_code, 403)

    def test_deleted_property_releases_a_free_slot(self):
        self._post(5)
        first = Property.objects.filter(owner=self.user).first()
        first.delete()
        r = self.client.post(LIST_URL, property_payload(title="Refill"), format="json")
        self.assertEqual(r.status_code, 201, r.data)

    def test_purpose_choices_stored_correctly(self):
        for purpose in ("sale", "rent"):
            r = self.client.post(
                LIST_URL, property_payload(title=f"P-{purpose}", purpose=purpose), format="json"
            )
            self.assertEqual(r.status_code, 201, r.data)
            self.assertEqual(Property.objects.get(id=r.data["id"]).purpose, purpose)

    def test_legacy_personal_use_purpose_is_not_offered_for_new_listings(self):
        # Homlyo-2: "In Use" (purpose "use") is legacy - kept on existing
        # rows (see test_categories.py) but no longer accepted for new ones.
        r = self.client.post(
            LIST_URL, property_payload(title="P-use", purpose="use"), format="json"
        )
        self.assertEqual(r.status_code, 400, r.data)
        self.assertIn("purpose", r.data.get("errors", r.data))
        self.assertFalse(Property.objects.filter(title="P-use").exists())


@override_settings(**EMAIL_OVERRIDE)
class PropertyContactOwnerTests(TestCase):
    """Login-gated "contact owner": relayed via notification + email,
    neither party's contact details are ever exchanged directly.
    """

    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("contact-owner@example.com")
        self.buyer = make_user("contact-buyer@example.com")
        self.prop = Property.objects.create(owner=self.owner, **property_payload())

    def _url(self, prop_id):
        return f"{LIST_URL}{prop_id}/contact/"

    def test_requires_authentication(self):
        self.client.force_authenticate(user=None)
        r = self.client.post(self._url(self.prop.id), {"message": "Is this available?"}, format="json")
        self.assertEqual(r.status_code, 401)

    def test_sends_message_and_notifies_owner(self):
        from django.core import mail
        from dashboard.models import Notification

        self.client.force_authenticate(user=self.buyer)
        r = self.client.post(
            self._url(self.prop.id), {"message": "Is this still available?"}, format="json"
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(
            Notification.objects.filter(user=self.owner, notification_type="property").exists()
        )
        self.assertTrue(any(self.prop.title in m.subject for m in mail.outbox))

    def test_owner_cannot_contact_self(self):
        self.client.force_authenticate(user=self.owner)
        r = self.client.post(self._url(self.prop.id), {"message": "Hello there"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_message_too_short_is_rejected(self):
        self.client.force_authenticate(user=self.buyer)
        r = self.client.post(self._url(self.prop.id), {"message": "hi"}, format="json")
        self.assertEqual(r.status_code, 400)


@override_settings(**EMAIL_OVERRIDE)
class PropertyPreviewTests(TestCase):
    """Home Page marketplace preview: public, real data, no owner identity."""

    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("preview-owner@example.com")
        self.prop = Property.objects.create(
            owner=self.owner, **{**property_payload(), "aadhaar_last4": "1234"},
        )

    def test_preview_is_public_and_excludes_owner_and_identity_fields(self):
        self.client.force_authenticate(user=None)
        r = self.client.get(f"{LIST_URL}preview/")
        self.assertEqual(r.status_code, 200)
        row = next(x for x in r.data if x["id"] == self.prop.id)
        self.assertNotIn("owner", row)
        self.assertNotIn("aadhaar_last4", row)
        self.assertNotIn("masked_aadhaar", row)
        self.assertNotIn("description", row)
        self.assertIn("is_legally_verified", row)
        self.assertIn("is_protection_active", row)
