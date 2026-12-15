"""Publishing never waits for Property Verification.

A valid listing from an owner, agent or builder is public the moment it is
created: in the public list, the public detail, the Home Page preview and
the "recently listed" feed. Verification stays optional and separate. The
real moderation controls still apply: a listing on moderation hold is
hidden from everyone but its owner and staff, a deleted listing is gone,
and nobody can edit someone else's listing.
"""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from marketplace.models import ProfessionalProfile
from .models import Property, PropertyDocument
from .test_roles import EMAIL, TempMediaMixin, make_user, pdf_upload

PAYLOAD = dict(
    title="Sunny 2BHK near the metro", description="Bright flat, five minutes from the station.",
    property_type="apartment", purpose="rent", price=32000, area=1150, bedrooms=2, bathrooms=2,
    location="Plot 21, Road 5", locality="Madhapur", city="Hyderabad", state="Telangana",
    pincode="500081",
)


def _rows(resp):
    data = resp.data
    return data.get("results", data) if isinstance(data, dict) else data


@override_settings(**EMAIL)
class PublishVisibilityTests(TempMediaMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.owner = make_user("pub-owner@example.com")
        self.agent = make_user("pub-agent@example.com")
        ProfessionalProfile.objects.create(user=self.agent, kind="agent", display_name="Asha Realty",
                                           city="Hyderabad", status="pending")
        self.builder = make_user("pub-builder@example.com")
        ProfessionalProfile.objects.create(user=self.builder, kind="builder", display_name="Lake Homes",
                                           city="Hyderabad", status="approved")
        self.stranger = make_user("pub-stranger@example.com")
        self.legal = make_user("pub-legal@example.com", role="legal_expert")

    def _publish(self, user, **extra):
        self.client.force_authenticate(user=user)
        resp = self.client.post("/api/properties/properties/", {**PAYLOAD, **extra}, format="json")
        self.assertEqual(resp.status_code, 201, resp.data)
        return resp.data["id"]

    def _public_ids(self):
        self.client.force_authenticate(user=None)
        return {r["id"] for r in _rows(self.client.get("/api/properties/properties/?page_size=100"))}

    def _assert_public(self, pid):
        self.client.force_authenticate(user=None)
        self.assertIn(pid, self._public_ids())
        detail = self.client.get(f"/api/properties/properties/{pid}/")
        self.assertEqual(detail.status_code, 200)
        self.assertFalse(detail.data["is_verified"], "publishing must never verify a listing")
        self.assertEqual(detail.data["verification_status"], "not_requested")
        preview = {r["id"] for r in self.client.get("/api/properties/properties/preview/").data}
        self.assertIn(pid, preview)
        # Another signed-in member sees it too.
        self.client.force_authenticate(user=self.stranger)
        self.assertEqual(self.client.get(f"/api/properties/properties/{pid}/").status_code, 200)

    def test_owner_agent_and_builder_listings_are_public_immediately(self):
        for user, listed_by in ((self.owner, "owner"), (self.agent, "agent"), (self.builder, "builder")):
            with self.subTest(listed_by=listed_by):
                extra = {} if listed_by == "owner" else {"agent_name": "Asha Realty" if listed_by == "agent" else "Lake Homes"}
                pid = self._publish(user, listed_by=listed_by, title=f"{PAYLOAD['title']} {listed_by}", **extra)
                self._assert_public(pid)

    def test_moderation_hold_still_hides_a_listing(self):
        pid = self._publish(self.owner)
        Property.objects.filter(pk=pid).update(moderation_hold=True, moderation_note="Reported as duplicate")
        self.assertNotIn(pid, self._public_ids())
        self.assertEqual(self.client.get(f"/api/properties/properties/{pid}/").status_code, 404)
        self.client.force_authenticate(user=self.stranger)
        self.assertEqual(self.client.get(f"/api/properties/properties/{pid}/").status_code, 404)
        # The owner still sees it (with the note), so they can fix it.
        self.client.force_authenticate(user=self.owner)
        own = self.client.get(f"/api/properties/properties/{pid}/")
        self.assertEqual(own.status_code, 200)
        self.assertTrue(own.data["moderation_hold"])

    def test_deleted_listing_is_gone(self):
        pid = self._publish(self.owner)
        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self.client.delete(f"/api/properties/properties/{pid}/").status_code, 204)
        self.assertNotIn(pid, self._public_ids())
        self.assertEqual(self.client.get(f"/api/properties/properties/{pid}/").status_code, 404)

    def test_strangers_cannot_edit_or_delete(self):
        pid = self._publish(self.owner)
        self.client.force_authenticate(user=self.stranger)
        self.assertIn(self.client.patch(f"/api/properties/properties/{pid}/", {"price": 1}, format="json").status_code,
                      (403, 404))
        self.assertIn(self.client.delete(f"/api/properties/properties/{pid}/").status_code, (403, 404))
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.patch(f"/api/properties/properties/{pid}/", {"price": 1}, format="json").status_code,
                         401)
        self.assertEqual(Property.objects.get(pk=pid).price, PAYLOAD["price"])

    def test_optional_verification_still_works_and_stays_private(self):
        pid = self._publish(self.owner)
        prop = Property.objects.get(pk=pid)
        for kind in ("ownership", "address_proof"):
            PropertyDocument.objects.create(property=prop, doc_type=kind, file=pdf_upload(),
                                            original_name=f"{kind}.pdf")
        self.client.force_authenticate(user=self.owner)
        resp = self.client.post(f"/api/properties/properties/{pid}/request-verification/",
                                {"confirm": True}, format="json")
        self.assertEqual(resp.status_code, 200, resp.data)
        self.client.force_authenticate(user=self.legal)
        self.client.post(f"/api/properties/properties/{pid}/verify/",
                         {"action": "request_correction", "reason": "Upload page 2 of the deed"}, format="json")
        # Still public while verification is in progress or needs correction.
        self.assertIn(pid, self._public_ids())
        public = self.client.get(f"/api/properties/properties/{pid}/").data
        self.assertEqual(public["documents"], [])
        for private in ("rejection_reason", "aadhaar_last4", "masked_aadhaar", "verification_needs_info"):
            self.assertNotIn(private, public)
        self.assertFalse(public["is_verified"])
