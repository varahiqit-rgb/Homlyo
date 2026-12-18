"""Homlyo-3 Phase 4: listing details for all seven categories, gallery and
floor plans, opt-in verification, dashboard service statuses and the local
DEMO data commands."""

import io
import shutil
import tempfile
from pathlib import Path
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from dashboard.models import Notification, SavedProperty
from properties.models import Property, PropertyDocument, PropertyEnquiry, PropertyImage
from security.models import SecurityAssessment

LIST_URL = "/api/properties/properties/"
MEDIA = tempfile.mkdtemp(prefix="homlyo-p4-media-")


def make_user(email, role="user"):
    return User.objects.create_user(username=email, email=email, password="x-Strong-Pass-1",
                                    name=email.split("@")[0], role=role, is_verified=True)


def png_bytes(size=(64, 48), fmt="PNG"):
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", size, (19, 98, 79)).save(buf, fmt)
    return buf.getvalue()


BASE = {
    "description": "A pleasant listing for automated tests.",
    "location": "12 Test Street", "city": "Pune", "state": "Maharashtra",
}

CATEGORY_PAYLOADS = {
    "buy": {**BASE, "title": "Buy flat", "property_type": "apartment", "purpose": "sale",
            "price": "6500000", "area": "1200", "bedrooms": 2, "bathrooms": 2,
            "carpet_area": "980", "balconies": 2, "floor_number": 3, "total_floors": 10,
            "furnishing": "semi", "parking": 1, "facing": "east", "property_age_years": 4,
            "availability": "ready", "maintenance_monthly": "2500", "price_negotiable": True,
            "amenities": ["lift", "gym", "lift"]},
    "rent": {**BASE, "title": "Rent flat", "property_type": "apartment", "purpose": "rent",
             "price": "28000", "area": "1000", "bedrooms": 2, "bathrooms": 1,
             "furnishing": "fully", "security_deposit": "100000", "available_from": "2027-01-15"},
    "lease": {**BASE, "title": "Lease office", "property_type": "office", "purpose": "lease",
              "price": "150000", "area": "2400", "lease_duration_months": 36,
              "security_deposit": "900000", "furnishing": "fully", "parking": 4},
    "commercial": {**BASE, "title": "Retail shop", "property_type": "shop", "purpose": "sale",
                   "price": "9000000", "area": "650", "floor_number": 0, "total_floors": 2,
                   "amenities": ["power_backup", "cctv"]},
    "plots": {**BASE, "title": "Corner plot", "property_type": "plot", "purpose": "sale",
              "price": "4500000", "area": "2400", "facing": "north_east",
              "amenities": ["boundary_wall", "road_access"]},
    "new_projects": {**BASE, "title": "Tower 2BHK", "property_type": "apartment", "purpose": "sale",
                     "price": "7200000", "area": "1080", "bedrooms": 2, "bathrooms": 2,
                     "is_new_project": True, "project_name": "Test Towers",
                     "developer_name": "Test Builders", "availability": "under_construction",
                     "available_from": "2028-06-01"},
    "gated": {**BASE, "title": "Gated villa", "property_type": "villa", "purpose": "sale",
              "price": "21000000", "area": "3000", "bedrooms": 4, "bathrooms": 4,
              "plot_area": "4000", "in_gated_community": True, "project_name": "Palm Grove",
              "listed_by": "agent", "agent_name": "A. Agent"},
}


@override_settings(MEDIA_ROOT=MEDIA)
class ListingDetailsTests(TestCase):
    def setUp(self):
        self.owner = make_user("p4-owner@example.com")
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def test_every_category_can_be_created_and_lands_in_its_category(self):
        for key, payload in CATEGORY_PAYLOADS.items():
            if key == "lease":
                continue  # no longer offered for new listings (see the lease test below)
            # One owner per listing: normal users get 5 free listings.
            self.client.force_authenticate(make_user(f"cat-{key}@example.com"))
            r = self.client.post(LIST_URL, payload, format="json")
            self.assertEqual(r.status_code, 201, (key, r.data))
            r = self.client.get(f"{LIST_URL}?category={key}")
            titles = [p["title"] for p in r.data["results"]]
            self.assertIn(payload["title"], titles, key)

    def test_details_round_trip_and_amenities_deduplicated(self):
        r = self.client.post(LIST_URL, CATEGORY_PAYLOADS["buy"], format="json")
        self.assertEqual(r.status_code, 201, r.data)
        d = self.client.get(f"{LIST_URL}{r.data['id']}/").data
        self.assertEqual(d["amenities"], ["lift", "gym"])
        self.assertEqual(d["furnishing_display"], "Semi-furnished")
        self.assertEqual(d["facing_display"], "East")
        self.assertEqual(d["floor_number"], 3)
        self.assertTrue(d["price_negotiable"])
        self.assertEqual(d["gallery"], [])

    def test_lease_terms_and_new_project_dates_are_stored(self):
        # Lease listings can be created (under "Rent / Lease") with their
        # terms; an existing one keeps its terms when edited and is shown
        # under the Rent / Lease category.
        r = self.client.post(LIST_URL, CATEGORY_PAYLOADS["lease"], format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["purpose"], "lease")
        self.assertEqual(r.data["lease_duration_months"], CATEGORY_PAYLOADS["lease"]["lease_duration_months"])
        existing = Property.objects.create(owner=self.owner, **{
            k: v for k, v in CATEGORY_PAYLOADS["lease"].items() if k not in ("amenities",)
        })
        r = self.client.patch(f"{LIST_URL}{existing.id}/", {"lease_duration_months": 48, "purpose": "lease"},
                              format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["lease_duration_months"], 48)
        r = self.client.get(f"{LIST_URL}?category=rent")
        self.assertIn("Lease office", [p["title"] for p in r.data["results"]])
        r = self.client.post(LIST_URL, CATEGORY_PAYLOADS["new_projects"], format="json")
        self.assertEqual(r.data["available_from"], "2028-06-01")
        self.assertEqual(r.data["availability_display"], "Under construction")
        self.assertEqual(r.data["developer_name"], "Test Builders")

    def test_only_essential_fields_are_required(self):
        payload = {**BASE, "title": "Minimal", "property_type": "plot", "purpose": "sale",
                   "price": "100000", "area": "1000"}
        r = self.client.post(LIST_URL, payload, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        r = self.client.post(LIST_URL, {"title": "x"}, format="json")
        self.assertEqual(r.status_code, 400)
        for field in ("property_type", "purpose", "price", "area", "city", "state", "location",
                      "description"):
            self.assertIn(field, r.data["errors"])
        # Every Phase 4 detail is optional.
        for field in ("furnishing", "amenities", "carpet_area", "floor_number", "available_from"):
            self.assertNotIn(field, r.data["errors"])

    def test_invalid_details_are_rejected_with_field_messages(self):
        cases = [
            ({"amenities": ["helipad"]}, "amenities"),
            ({"carpet_area": "5000"}, "carpet_area"),
            ({"floor_number": 12, "total_floors": 10}, "floor_number"),
            ({"total_floors": 0}, "total_floors"),
            ({"balconies": 50}, "balconies"),
            ({"security_deposit": "-1"}, "security_deposit"),
            ({"maintenance_monthly": "-5"}, "maintenance_monthly"),
            ({"lease_duration_months": 0}, "lease_duration_months"),
            ({"listed_by": "agent", "agent_name": " "}, "agent_name"),
            ({"furnishing": "luxury"}, "furnishing"),
            ({"plot_area": "0"}, "plot_area"),
        ]
        for extra, field in cases:
            r = self.client.post(LIST_URL, {**CATEGORY_PAYLOADS["buy"], **extra}, format="json")
            self.assertEqual(r.status_code, 400, extra)
            self.assertIn(field, r.data["errors"], (extra, r.data))

    def test_owner_listing_clears_agent_name(self):
        r = self.client.post(LIST_URL, {**CATEGORY_PAYLOADS["buy"], "listed_by": "owner",
                                        "agent_name": "Someone"}, format="json")
        self.assertEqual(r.data["agent_name"], "")

    def test_partial_update_checks_against_stored_values(self):
        r = self.client.post(LIST_URL, CATEGORY_PAYLOADS["buy"], format="json")
        url = f"{LIST_URL}{r.data['id']}/"
        r = self.client.patch(url, {"floor_number": 11}, format="json")  # stored total = 10
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(url, {"floor_number": 9, "furnishing": "fully"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)

    def test_other_users_cannot_edit_details(self):
        r = self.client.post(LIST_URL, CATEGORY_PAYLOADS["buy"], format="json")
        other = APIClient()
        other.force_authenticate(make_user("p4-other@example.com"))
        r = other.patch(f"{LIST_URL}{r.data['id']}/", {"furnishing": "fully"}, format="json")
        self.assertEqual(r.status_code, 403)

    def test_list_cards_include_card_fields(self):
        self.client.post(LIST_URL, CATEGORY_PAYLOADS["new_projects"], format="json")
        row = self.client.get(f"{LIST_URL}?mine=1").data["results"][0]
        self.assertEqual(row["availability"], "under_construction")
        self.assertIn("available_from", row)


@override_settings(MEDIA_ROOT=MEDIA)
class GalleryTests(TestCase):
    def setUp(self):
        self.owner = make_user("g-owner@example.com")
        self.other = make_user("g-other@example.com")
        self.admin = make_user("g-admin@example.com", role="admin")
        self.prop = Property.objects.create(owner=self.owner, title="Gallery home", property_type="villa",
                                            purpose="sale", description="d", price=1, location="l",
                                            city="Pune", state="Maharashtra", area=100)
        self.url = f"{LIST_URL}{self.prop.id}/images/"

    def as_(self, user):
        c = APIClient()
        if user:
            c.force_authenticate(user)
        return c

    def upload(self, user, kind="photo", data=None, name="p.png", ctype="image/png"):
        f = SimpleUploadedFile(name, data if data is not None else png_bytes(), content_type=ctype)
        return self.as_(user).post(self.url, {"image": f, "kind": kind, "caption": " Front "},
                                   format="multipart")

    def test_owner_uploads_photo_and_floor_plan_with_variants(self):
        r = self.upload(self.owner)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["caption"], "Front")
        self.assertIsNotNone(r.data["image_sources"])  # AVIF/WebP pipeline ran
        r = self.upload(self.owner, kind="floor_plan")
        self.assertEqual(r.status_code, 201)
        detail = self.as_(None).get(f"{LIST_URL}{self.prop.id}/").data
        self.assertEqual(sorted(g["kind"] for g in detail["gallery"]), ["floor_plan", "photo"])

    def test_gallery_is_public_but_uploads_are_owner_or_admin_only(self):
        self.upload(self.owner)
        self.assertEqual(self.as_(None).get(self.url).status_code, 200)
        self.assertEqual(self.upload(None).status_code, 401)
        self.assertEqual(self.upload(self.other).status_code, 403)
        self.assertEqual(self.upload(self.admin).status_code, 201)

    def test_server_side_upload_validation(self):
        r = self.upload(self.owner, data=b"not an image", name="x.png")
        self.assertEqual(r.status_code, 400)
        r = self.upload(self.owner, name="x.gif", ctype="image/gif")
        self.assertEqual(r.status_code, 400)
        r = self.upload(self.owner, data=b"GIF89a not really", name="x.jpg", ctype="image/jpeg")
        self.assertEqual(r.status_code, 400)  # not a real JPG, PNG or WEBP
        # A real PNG saved with a .jpg name is a valid photo: accepted and
        # stored under its real extension (test_listing_photos_verification).
        r = self.upload(self.owner, data=png_bytes(fmt="PNG"), name="x.jpg", ctype="image/jpeg")
        self.assertEqual(r.status_code, 201)
        self.assertTrue(PropertyImage.objects.get(pk=r.data["id"]).image.name.endswith(".png"))
        r = self.upload(self.owner, kind="video")
        self.assertEqual(r.status_code, 400)
        big = SimpleUploadedFile("big.png", b"0" * (5 * 1024 * 1024 + 1), content_type="image/png")
        r = self.as_(self.owner).post(self.url, {"image": big}, format="multipart")
        self.assertEqual(r.status_code, 400)

    def test_floor_plan_limit(self):
        for _ in range(PropertyImage.MAX_FLOOR_PLANS):
            self.assertEqual(self.upload(self.owner, kind="floor_plan").status_code, 201)
        r = self.upload(self.owner, kind="floor_plan")
        self.assertEqual(r.status_code, 400)
        self.assertIn("at most", str(r.data))

    def test_caption_edit_and_delete_owner_only(self):
        img_id = self.upload(self.owner).data["id"]
        url = f"{self.url}{img_id}/"
        self.assertEqual(self.as_(self.other).patch(url, {"caption": "x"}, format="json").status_code, 404)
        self.assertEqual(self.as_(self.other).delete(url).status_code, 404)
        r = self.as_(self.owner).patch(url, {"caption": "Kitchen", "kind": "floor_plan"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["caption"], "Kitchen")
        self.assertEqual(r.data["kind"], "photo")  # kind is not editable here
        self.assertEqual(self.as_(self.owner).delete(url).status_code, 204)
        self.assertFalse(PropertyImage.objects.filter(id=img_id).exists())

    def test_deleting_listing_removes_gallery(self):
        self.upload(self.owner)
        self.prop.delete()
        self.assertEqual(PropertyImage.objects.count(), 0)


@override_settings(MEDIA_ROOT=MEDIA)
class OptInVerificationTests(TestCase):
    def setUp(self):
        self.owner = make_user("v-owner@example.com")
        self.legal = make_user("v-legal@example.com", role="legal_expert")
        self.admin = make_user("v-admin@example.com", role="admin")
        self.other = make_user("v-other@example.com")
        c = APIClient()
        c.force_authenticate(self.owner)
        self.owner_client = c
        r = c.post(LIST_URL, CATEGORY_PAYLOADS["buy"], format="json")
        self.pid = r.data["id"]
        self.url = f"{LIST_URL}{self.pid}/request-verification/"

    def as_(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def add_doc(self, doc_type):
        f = SimpleUploadedFile(f"{doc_type}.pdf", b"%PDF-1.4 test", content_type="application/pdf")
        r = self.owner_client.post(f"{LIST_URL}{self.pid}/documents/", {"doc_type": doc_type, "file": f},
                                   format="multipart")
        self.assertEqual(r.status_code, 201, r.data)

    def test_new_listing_starts_not_requested_and_out_of_the_queue(self):
        d = self.owner_client.get(f"{LIST_URL}{self.pid}/").data
        self.assertEqual(d["verification_status"], "not_requested")
        self.assertTrue(all(s["state"] == "pending" for s in d["verification_timeline"]))
        self.assertEqual(d["verification_timeline"][0]["label"], "Verification not requested")
        queue = self.as_(self.legal).get(f"{LIST_URL}?queue=verification").data["results"]
        self.assertNotIn(self.pid, [p["id"] for p in queue])

    def test_reviewers_cannot_act_before_the_owner_requests(self):
        r = self.as_(self.legal).post(f"{LIST_URL}{self.pid}/verify/", {"action": "approve"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.owner_client.post(f"{LIST_URL}{self.pid}/submit/")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Request verification", str(r.data))

    def test_uploading_documents_alone_does_not_request(self):
        self.add_doc("ownership")
        self.assertEqual(Property.objects.get(pk=self.pid).verification_status, "not_requested")

    def test_request_needs_confirmation_and_required_documents(self):
        r = self.owner_client.post(self.url, {}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("confirm", r.data["errors"])
        r = self.owner_client.post(self.url, {"confirm": "yes"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.owner_client.post(self.url, {"confirm": True}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Property Ownership Document", str(r.data["errors"]["documents"]))
        self.add_doc("ownership")
        r = self.owner_client.post(self.url, {"confirm": True}, format="json")
        self.assertIn("Property Address Proof", str(r.data["errors"]["documents"]))

    def test_owner_request_moves_to_pending_and_into_the_queue(self):
        self.add_doc("ownership")
        self.add_doc("address_proof")
        r = self.owner_client.post(self.url, {"confirm": True}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["verification_status"], "pending")
        self.assertTrue(Notification.objects.filter(user=self.owner, title="Verification requested").exists())
        queue = self.as_(self.legal).get(f"{LIST_URL}?queue=verification").data["results"]
        self.assertIn(self.pid, [p["id"] for p in queue])
        r = self.owner_client.post(self.url, {"confirm": True}, format="json")
        self.assertEqual(r.status_code, 400)  # not twice
        r = self.as_(self.legal).post(f"{LIST_URL}{self.pid}/verify/", {"action": "approve"}, format="json")
        self.assertEqual(r.status_code, 200)

    def test_only_the_owner_may_request(self):
        self.add_doc("ownership")
        self.add_doc("address_proof")
        for user in (self.other, self.legal, self.admin):
            r = self.as_(user).post(self.url, {"confirm": True}, format="json")
            self.assertEqual(r.status_code, 404, user.email)
        self.assertEqual(APIClient().post(self.url, {"confirm": True}, format="json").status_code, 401)
        self.assertEqual(Property.objects.get(pk=self.pid).verification_status, "not_requested")

    def test_existing_listings_keep_their_state(self):
        old = Property.objects.create(owner=self.owner, title="Older listing", property_type="villa",
                                      purpose="sale", description="d", price=1, location="l",
                                      city="Pune", state="Maharashtra", area=100,
                                      verification_status="pending")
        self.assertEqual(Property.objects.get(pk=old.pk).verification_status, "pending")
        r = self.owner_client.post(f"{LIST_URL}{old.id}/request-verification/", {"confirm": True},
                                   format="json")
        self.assertEqual(r.status_code, 400)

    def test_public_viewers_do_not_get_the_timeline(self):
        d = self.as_(self.other).get(f"{LIST_URL}{self.pid}/").data
        self.assertEqual(d["verification_status"], "not_requested")
        self.assertNotIn("verification_timeline", d)


@override_settings(MEDIA_ROOT=MEDIA)
class DashboardServicesTests(TestCase):
    def setUp(self):
        self.owner = make_user("s-owner@example.com")
        self.other = make_user("s-other@example.com")
        mk = lambda title, vs, owner=None: Property.objects.create(  # noqa: E731
            owner=owner or self.owner, title=title, property_type="villa", purpose="sale",
            description="d", price=1, location="l", city="Pune", state="Maharashtra", area=100,
            verification_status=vs, is_verified=vs == "approved")
        self.a = mk("Alpha", "not_requested")
        self.b = mk("Beta", "approved")
        self.c = mk("Gamma", "pending")
        mk("Theirs", "pending", owner=self.other)
        SecurityAssessment.objects.create(user=self.owner, property_id=self.b.id, status="scheduled")
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def test_statuses_are_real_and_owner_scoped(self):
        from payments.factory import payments_enabled

        r = self.client.get("/api/dashboard/property-services/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["payments_enabled"], payments_enabled())
        rows = {row["title"]: row for row in r.data["properties"]}
        self.assertEqual(set(rows), {"Alpha", "Beta", "Gamma"})
        self.assertTrue(rows["Alpha"]["can_request_verification"])
        self.assertFalse(rows["Gamma"]["can_request_verification"])
        self.assertEqual(rows["Beta"]["assessment"]["status"], "scheduled")
        self.assertFalse(rows["Beta"]["can_request_assessment"])
        self.assertTrue(rows["Alpha"]["can_request_assessment"])
        self.assertEqual(rows["Alpha"]["verification_display"], "Not requested")

    def test_requires_sign_in(self):
        self.assertEqual(APIClient().get("/api/dashboard/property-services/").status_code, 401)

    def test_summary_counts_not_requested_separately(self):
        s = self.client.get("/api/dashboard/summary/").data
        self.assertEqual(s["properties"]["not_requested"], 1)
        self.assertEqual(s["verification"]["not_requested"], 1)
        self.assertEqual(s["verification"]["submitted"], 2)

    def test_assessment_request_later_reuses_existing_endpoint(self):
        r = self.client.post("/api/security/assessments/", {"property_id": self.a.id}, format="json")
        self.assertEqual(r.status_code, 201)
        other = APIClient()
        other.force_authenticate(self.other)
        r = other.post("/api/security/assessments/", {"property_id": self.a.id}, format="json")
        self.assertEqual(r.status_code, 400)


