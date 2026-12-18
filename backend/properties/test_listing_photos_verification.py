"""Posting a listing vs. Property Verification, Open Plot / Open Land under
Sell and Rent / Lease, and listing photo uploads.

* Posting never starts verification: every way of creating a listing leaves
  it ``not_requested`` and out of the legal queue. Verification starts only
  through the explicit request-verification service.
* Open Plot and Open Land can be listed for sale, rent and lease; they save,
  reload, filter and keep their type on edit.
* Real JPEG / PNG / WebP photos are accepted even when the browser or
  Windows reports an unusual extension or MIME type; files that aren't
  real images are refused with a clear message. All test images are
  generated in memory; no sample photos or records are used.
"""

import io

from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import Property, PropertyImage
from .test_phase4 import BASE, CATEGORY_PAYLOADS, MEDIA, make_user

LIST_URL = "/api/properties/properties/"


def image_bytes(fmt="JPEG", size=(64, 48)):
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", size, (19, 98, 79)).save(buf, fmt)
    return buf.getvalue()


def as_client(user=None):
    c = APIClient()
    if user:
        c.force_authenticate(user)
    return c


@override_settings(MEDIA_ROOT=MEDIA)
class PostingDoesNotStartVerificationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = make_user("post-owner@example.com")
        self.legal = make_user("post-legal@example.com", role="legal_expert")

    def test_model_default_is_not_requested(self):
        # Admin, seed commands and imports create rows without the API.
        p = Property.objects.create(owner=self.owner, title="Imported villa", property_type="villa",
                                    purpose="sale", description="d" * 20, price=1, location="l",
                                    city="Pune", state="Maharashtra", area=100)
        p.refresh_from_db()
        self.assertEqual(p.verification_status, "not_requested")
        self.assertFalse(p.is_verified)

    def test_api_post_stays_out_of_verification_and_sends_only_the_listed_email(self):
        mail.outbox.clear()
        r = as_client(self.owner).post(LIST_URL, CATEGORY_PAYLOADS["buy"], format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["verification_status"], "not_requested")
        self.assertFalse(r.data["is_verified"])
        subjects = [m.subject for m in mail.outbox]
        self.assertNotIn("Property Verification requested", subjects)
        queue = as_client(self.legal).get(f"{LIST_URL}?queue=verification").data["results"]
        self.assertNotIn(r.data["id"], [p["id"] for p in queue])

    def test_client_cannot_post_a_listing_straight_into_verification(self):
        payload = {**CATEGORY_PAYLOADS["buy"], "verification_status": "pending", "is_verified": True}
        r = as_client(self.owner).post(LIST_URL, payload, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["verification_status"], "not_requested")
        self.assertFalse(r.data["is_verified"])

    def test_resubmitting_sends_the_verification_email_not_the_listed_email(self):
        p = Property.objects.create(owner=self.owner, title="Rejected villa", property_type="villa",
                                    purpose="sale", description="d" * 20, price=1, location="l",
                                    city="Pune", state="Maharashtra", area=100,
                                    verification_status="rejected", rejection_reason="Blurred deed")
        f = SimpleUploadedFile("ownership.pdf", b"%PDF-1.4 test", content_type="application/pdf")
        r = as_client(self.owner).post(f"{LIST_URL}{p.id}/documents/", {"doc_type": "ownership", "file": f},
                                       format="multipart")
        self.assertEqual(r.status_code, 201, r.data)
        mail.outbox.clear()
        r = as_client(self.owner).post(f"{LIST_URL}{p.id}/submit/", {}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["verification_status"], "pending")
        subjects = [m.subject for m in mail.outbox]
        self.assertIn("Property Verification requested", subjects)
        self.assertNotIn("Your property is now listed in the Property Marketplace", subjects)


@override_settings(MEDIA_ROOT=MEDIA)
class OpenPlotAndOpenLandUnderSellAndRentTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = make_user("land-owner@example.com")

    def create(self, property_type, purpose, title):
        payload = {**BASE, "title": title, "property_type": property_type, "purpose": purpose,
                   "price": "25000" if purpose != "sale" else "4500000", "area": "2400"}
        # One owner per listing keeps each post inside the free listing limit.
        owner = make_user(f"{property_type}-{purpose}@example.com")
        r = as_client(owner).post(LIST_URL, payload, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def titles(self, **query):
        return [p["title"] for p in as_client().get(LIST_URL, query).data["results"]]

    def test_each_land_type_saves_reloads_and_filters_for_sale_rent_and_lease(self):
        labels = {"plot": "Open Plot", "open_land": "Open Land"}
        for ptype, label in labels.items():
            for purpose in ("sale", "rent", "lease"):
                title = f"{label} for {purpose}"
                created = self.create(ptype, purpose, title)
                detail = as_client().get(f"{LIST_URL}{created['id']}/").data
                self.assertEqual(detail["property_type"], ptype)
                self.assertEqual(detail["property_type_display"], label)
                self.assertEqual(detail["purpose"], purpose)
                self.assertIn(title, self.titles(property_type=ptype))
                self.assertIn(title, self.titles(category="plots"))
                category = "buy" if purpose == "sale" else "rent"
                self.assertIn(title, self.titles(category=category), (ptype, purpose))
                other = "rent" if purpose == "sale" else "buy"
                self.assertNotIn(title, self.titles(category=other), (ptype, purpose))
        self.assertIn("Open Land for lease", self.titles(purpose="rent,lease"))

    def test_editing_a_land_listing_keeps_its_type_and_purpose(self):
        created = self.create("open_land", "lease", "Lease land")
        owner = Property.objects.get(pk=created["id"]).owner
        r = as_client(owner).patch(f"{LIST_URL}{created['id']}/", {"price": "30000"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["property_type"], "open_land")
        self.assertEqual(r.data["purpose"], "lease")
        stored = Property.objects.get(pk=created["id"])
        self.assertEqual((stored.property_type, stored.purpose), ("open_land", "lease"))


@override_settings(MEDIA_ROOT=MEDIA)
class ListingPhotoUploadTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = make_user("photo-owner@example.com")
        self.prop = Property.objects.create(owner=self.owner, title="Photo home", property_type="villa",
                                            purpose="sale", description="d" * 20, price=1, location="l",
                                            city="Pune", state="Maharashtra", area=100)
        self.url = f"{LIST_URL}{self.prop.id}/images/"

    def upload(self, name, data, ctype):
        f = SimpleUploadedFile(name, data, content_type=ctype)
        return as_client(self.owner).post(self.url, {"image": f, "kind": "photo"}, format="multipart")

    def stored_name(self, image_id):
        return PropertyImage.objects.get(pk=image_id).image.name

    def test_jpeg_png_and_webp_are_accepted(self):
        for name, fmt, ctype in (("front.jpg", "JPEG", "image/jpeg"), ("side.jpeg", "JPEG", "image/jpeg"),
                                 ("hall.png", "PNG", "image/png"), ("garden.webp", "WEBP", "image/webp")):
            r = self.upload(name, image_bytes(fmt), ctype)
            self.assertEqual(r.status_code, 201, (name, r.data))

    def test_real_photos_with_unusual_names_or_types_are_not_refused(self):
        cases = [
            # (upload name, real format, MIME reported by the browser, stored extension)
            ("scan.jfif", "JPEG", "image/jpeg", ".jpg"),
            ("old.jpg", "JPEG", "image/pjpeg", ".jpg"),
            ("phone.jpg", "JPEG", "image/jpg", ".jpg"),
            ("shared.jpg", "JPEG", "application/octet-stream", ".jpg"),
            ("screenshot.jpg", "PNG", "image/jpeg", ".png"),  # a PNG saved as .jpg
            ("export.jpg", "WEBP", "image/jpeg", ".webp"),    # a WebP saved as .jpg
            # Django's image field replaces the browser-declared type with the
            # decoded one, so the real content decides even for a wrong label.
            ("page.jpg", "JPEG", "text/html", ".jpg"),
        ]
        for name, fmt, ctype, ext in cases:
            r = self.upload(name, image_bytes(fmt), ctype)
            self.assertEqual(r.status_code, 201, (name, ctype, r.data))
            self.assertTrue(self.stored_name(r.data["id"]).endswith(ext), (name, self.stored_name(r.data["id"])))

    def test_files_that_are_not_usable_photos_are_refused_with_a_clear_message(self):
        truncated = image_bytes("JPEG", size=(400, 300))[:600]
        bad = [
            # Django's image field refuses non-images before our checks run.
            ("notes.jpg", b"this is not an image", "image/jpeg", "valid image"),
            ("cut.jpg", truncated, "image/jpeg", "damaged"),
            ("anim.gif", image_bytes("GIF"), "image/gif", "JPG, PNG"),
            ("anim.jpg", image_bytes("GIF"), "image/jpeg", "JPG, PNG"),
            ("deed.pdf", b"%PDF-1.4 test", "application/pdf", "valid image"),
        ]
        for name, data, ctype, words in bad:
            r = self.upload(name, data, ctype)
            self.assertEqual(r.status_code, 400, (name, r.data))
            if words == "damaged":
                self.assertTrue("damaged" in str(r.data) or "valid image" in str(r.data), (name, r.data))
            else:
                self.assertIn(words, str(r.data), name)
        self.assertEqual(PropertyImage.objects.filter(property=self.prop).count(), 0)

    def test_five_mb_limit_is_kept(self):
        import os

        from PIL import Image

        noise = Image.frombytes("RGB", (1800, 1400), os.urandom(1800 * 1400 * 3))
        buf = io.BytesIO()
        noise.save(buf, "PNG")  # random pixels don't compress: about 7.5 MB
        self.assertGreater(len(buf.getvalue()), 5 * 1024 * 1024)
        r = self.upload("big.png", buf.getvalue(), "image/png")
        self.assertEqual(r.status_code, 400)
        self.assertIn("5 MB", str(r.data))

    def test_gallery_photos_have_absolute_urls_and_survive_an_edit(self):
        for i, fmt in enumerate(("JPEG", "PNG", "WEBP")):
            self.assertEqual(self.upload(f"p{i}.jpg", image_bytes(fmt), "image/jpeg").status_code, 201)
        r = as_client(self.owner).patch(f"{LIST_URL}{self.prop.id}/", {"title": "Photo home, edited"},
                                        format="json")
        self.assertEqual(r.status_code, 200, r.data)
        detail = as_client().get(f"{LIST_URL}{self.prop.id}/").data
        photos = [g for g in detail["gallery"] if g["kind"] == "photo"]
        self.assertEqual(len(photos), 3)
        for g in photos:
            self.assertTrue(g["image"].startswith("http://testserver/"), g["image"])
