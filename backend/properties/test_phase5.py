"""Platform phase 5: map pins, listing hygiene, sitemap, scheduler heartbeat."""

from unittest import mock

from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from dashboard.models import SchedulerRun
from properties.models import Property
from properties.test_categories import make_property
from properties.tests import EMAIL_OVERRIDE, make_user, property_payload

LIST_URL = "/api/properties/properties/"
PINS_URL = f"{LIST_URL}map-pins/"


@override_settings(**EMAIL_OVERRIDE)
class MapPinTests(TestCase):
    def setUp(self):
        self.owner = make_user("pins-owner@example.com")
        self.a = make_property(self.owner, "Pinned Pune", city="Pune", latitude="18.52", longitude="73.85")
        self.b = make_property(self.owner, "Pinned Mumbai", city="Mumbai", latitude="19.07", longitude="72.87",
                               purpose="rent")
        make_property(self.owner, "No pin", city="Pune")
        self.held = make_property(self.owner, "Held", city="Pune", latitude="18.5", longitude="73.8",
                                  moderation_hold=True)

    def test_public_pins_follow_list_filters_and_hide_private_data(self):
        r = APIClient().get(PINS_URL)
        self.assertEqual(r.status_code, 200)
        self.assertEqual({p["title"] for p in r.data["results"]}, {"Pinned Pune", "Pinned Mumbai"})
        self.assertEqual(r.data["count"], 2)
        self.assertFalse(r.data["truncated"])
        pin = r.data["results"][0]
        self.assertEqual(set(pin), {"id", "title", "latitude", "longitude", "price", "purpose",
                                    "property_type", "city", "locality", "verified"})
        self.assertIsInstance(pin["latitude"], float)
        r = APIClient().get(PINS_URL, {"city": "pune"})
        self.assertEqual([p["title"] for p in r.data["results"]], ["Pinned Pune"])
        r = APIClient().get(PINS_URL, {"category": "rent"})
        self.assertEqual([p["title"] for p in r.data["results"]], ["Pinned Mumbai"])

    def test_verified_badge_follows_the_listing(self):
        self.a.is_verified = True
        self.a.verification_status = "approved"
        self.a.save()
        verified = {p["title"]: p["verified"] for p in APIClient().get(PINS_URL).data["results"]}
        self.assertEqual(verified, {"Pinned Pune": True, "Pinned Mumbai": False})

    def test_text_search_covers_address_pin_state_and_combined_places(self):
        self.a.locality, self.a.location = "Baner", "Survey 12, Balewadi High Street"
        self.a.pincode, self.a.state = "411045", "Maharashtra"
        self.a.save()
        for url in (PINS_URL, LIST_URL):
            for q in ("Baner, Pune", "pune baner", "Balewadi High Street", "411045", "Baner Maharashtra"):
                r = APIClient().get(url, {"q": q})
                self.assertEqual([p["title"] for p in r.data["results"]], ["Pinned Pune"], (url, q))
            self.assertEqual(APIClient().get(url, {"q": "Baner Mumbai"}).data["count"], 0)

    def test_pins_are_capped(self):
        with mock.patch("properties.views.MAP_PIN_LIMIT", 1):
            r = APIClient().get(PINS_URL)
        self.assertEqual(len(r.data["results"]), 1)
        self.assertTrue(r.data["truncated"])
        self.assertEqual(r.data["count"], 2)


@override_settings(**EMAIL_OVERRIDE)
class ListingHygieneTests(TestCase):
    def setUp(self):
        self.owner = make_user("hygiene@example.com")
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def test_phone_numbers_and_emails_are_refused_in_listing_text(self):
        for text in ("Call 98765 43210 for a visit", "WhatsApp +91-9876543210", "mail me at a.b@example.com"):
            r = self.client.post(LIST_URL, property_payload(description=f"Nice flat. {text}"), format="json")
            self.assertEqual(r.status_code, 400, text)
            self.assertIn("description", r.data["errors"])
        r = self.client.post(LIST_URL, property_payload(title="Flat 9876543210"), format="json")
        self.assertIn("title", r.data["errors"])

    def test_ordinary_numbers_are_fine(self):
        r = self.client.post(LIST_URL, property_payload(
            description="1450 sq.ft, built 2019, PIN 560066, asking 65,00,000, 3 BHK on floor 4 of 12."),
            format="json")
        self.assertEqual(r.status_code, 201, r.data)

    def test_exact_duplicate_of_own_listing_is_refused(self):
        self.assertEqual(self.client.post(LIST_URL, property_payload(), format="json").status_code, 201)
        r = self.client.post(LIST_URL, property_payload(title="sunrise apartment"), format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("title", r.data["errors"])
        # A different price is a different listing.
        r = self.client.post(LIST_URL, property_payload(price="5100000.00"), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        # Another owner may list a similar property.
        other = APIClient()
        other.force_authenticate(make_user("other-hygiene@example.com"))
        self.assertEqual(other.post(LIST_URL, property_payload(), format="json").status_code, 201)

    def test_editing_an_older_listing_does_not_trip_the_checks(self):
        old = make_property(self.owner, "Old flat", description="Old text with 9876543210 from before")
        r = self.client.patch(f"{LIST_URL}{old.id}/", {"price": "200"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)


@override_settings(**EMAIL_OVERRIDE, FRONTEND_BASE_URL="https://www.example.test")
class SitemapTests(TestCase):
    def test_lists_public_listings_and_areas_but_not_held_ones(self):
        owner = make_user("sitemap@example.com")
        shown = make_property(owner, "Shown", city="Navi Mumbai", locality="Vashi")
        held = make_property(owner, "Held", city="Pune", moderation_hold=True)
        r = self.client.get("/sitemap-listings.xml")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/xml; charset=utf-8")
        body = r.content.decode()
        self.assertIn(f"https://www.example.test/property/{shown.id}</loc>", body)
        self.assertIn("https://www.example.test/area/navi-mumbai</loc>", body)
        self.assertIn("https://www.example.test/area/navi-mumbai_vashi</loc>", body)
        self.assertNotIn(f"/property/{held.id}<", body)
        self.assertNotIn("/area/pune<", body)


@override_settings(**EMAIL_OVERRIDE)
class SchedulerHeartbeatTests(TestCase):
    def test_run_records_each_job_and_admin_sees_status(self):
        def fake(name, **kwargs):
            if name == "send_saved_search_alerts":
                raise RuntimeError("smtp down")

        with mock.patch("dashboard.management.commands.run_scheduler.call_command", side_effect=fake):
            call_command("run_scheduler", "--once")
        rows = {r.job: r for r in SchedulerRun.objects.all()}
        self.assertTrue(rows["send_queued_emails"].last_ok)
        self.assertFalse(rows["send_saved_search_alerts"].last_ok)
        self.assertIn("smtp down", rows["send_saved_search_alerts"].last_error)
        self.assertEqual(rows["send_saved_search_alerts"].failures, 1)

        admin = make_user("sched-admin@example.com", role="admin")
        client = APIClient()
        client.force_authenticate(admin)
        r = client.get("/api/admin/system/")
        self.assertEqual(r.status_code, 200, r.data)
        sched = r.data["scheduler"]
        self.assertFalse(sched["healthy"])
        by_job = {j["job"]: j for j in sched["jobs"]}
        self.assertFalse(by_job["send_queued_emails"]["late"])
        self.assertFalse(by_job["send_saved_search_alerts"]["last_ok"])

    def test_never_run_is_reported_late(self):
        admin = make_user("sched-admin2@example.com", role="admin")
        client = APIClient()
        client.force_authenticate(admin)
        sched = client.get("/api/admin/system/").data["scheduler"]
        self.assertFalse(sched["healthy"])
        self.assertTrue(all(j["late"] for j in sched["jobs"]))


class RequestIdTests(TestCase):
    def test_unsafe_request_ids_are_replaced(self):
        r = self.client.get("/healthz/", HTTP_X_REQUEST_ID="abc\r\nSet-Cookie: x=1")
        self.assertRegex(r["X-Request-ID"], r"^[0-9a-f]{16}$")
        r = self.client.get("/healthz/", HTTP_X_REQUEST_ID="trace-1234abcd")
        self.assertEqual(r["X-Request-ID"], "trace-1234abcd")


class PurposeOfferTests(TestCase):
    def test_rent_and_lease_are_offered_personal_use_is_legacy(self):
        self.assertEqual(Property.OFFERED_PURPOSES, ("sale", "rent", "lease"))
        self.assertEqual(Property.LEGACY_PURPOSES, ("use",))
