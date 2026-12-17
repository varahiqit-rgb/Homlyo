"""Property type LOV (Open Plot / Open Land) and the Rent / Lease category.

* "plot" keeps its stored key; only its label became "Open Plot".
* "open_land" is a new land type: creatable, filterable, in Plots & Lands.
* Rent and Lease are both offered and share the Rent / Lease category; the
  ?purpose= filter accepts "rent,lease" while single values work as before.
"""

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .categories import CATEGORIES
from .models import Property
from .test_phase4 import BASE, CATEGORY_PAYLOADS, MEDIA, make_user

LIST_URL = "/api/properties/properties/"


@override_settings(MEDIA_ROOT=MEDIA)
class PropertyTypeLovTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("lov-owner@example.com")
        self.client.force_authenticate(self.owner)

    def test_no_duplicate_type_keys_or_labels(self):
        keys = [k for k, _ in Property.PROPERTY_TYPES]
        labels = [label.lower() for _, label in Property.PROPERTY_TYPES]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual(len(labels), len(set(labels)))

    def test_plot_keeps_its_key_and_is_labelled_open_plot(self):
        r = self.client.post(LIST_URL, {**CATEGORY_PAYLOADS["plots"], "title": "Corner open plot"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["property_type"], "plot")
        self.assertEqual(r.data["property_type_display"], "Open Plot")

    def test_open_land_can_be_listed_and_found_under_plots(self):
        payload = {**BASE, "title": "Two acre open land", "property_type": "open_land", "purpose": "sale",
                   "price": "4500000", "area": "87120"}
        r = self.client.post(LIST_URL, payload, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["property_type_display"], "Open Land")
        self.assertIn("open_land", Property.LAND_TYPES)
        self.client.force_authenticate(None)
        titles = lambda q: [p["title"] for p in self.client.get(LIST_URL, q).data["results"]]  # noqa: E731
        self.assertIn("Two acre open land", titles({"category": "plots"}))
        self.assertIn("Two acre open land", titles({"property_type": "open_land"}))
        self.assertNotIn("Two acre open land", titles({"property_type": "plot"}))

    def test_existing_plot_rows_are_untouched(self):
        old = Property.objects.create(owner=self.owner, title="Old plot", property_type="plot", purpose="sale",
                                      description="x" * 20, price=100, location="X", city="Pune",
                                      state="Maharashtra", area=1000)
        old.refresh_from_db()
        self.assertEqual(old.property_type, "plot")
        self.assertEqual(old.get_property_type_display(), "Open Plot")

    def test_unknown_type_is_rejected(self):
        r = self.client.post(LIST_URL, {**CATEGORY_PAYLOADS["plots"], "property_type": "open_plot"}, format="json")
        self.assertEqual(r.status_code, 400)


@override_settings(MEDIA_ROOT=MEDIA)
class RentLeaseTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        owner = make_user("rl-owner@example.com")
        self.client.force_authenticate(owner)
        for key in ("rent", "lease", "buy"):
            r = self.client.post(LIST_URL, CATEGORY_PAYLOADS[key], format="json")
            self.assertEqual(r.status_code, 201, r.data)
        self.client.force_authenticate(None)

    def titles(self, **q):
        return sorted(p["title"] for p in self.client.get(LIST_URL, q).data["results"])

    def test_category_label(self):
        self.assertEqual(dict((c["key"], c["label"]) for c in CATEGORIES)["rent"], "Rent / Lease")

    def test_rent_lease_category_and_multi_purpose_filter(self):
        both = ["Lease office", "Rent flat"]
        self.assertEqual(self.titles(category="rent"), both)
        self.assertEqual(self.titles(purpose="rent,lease"), both)
        # Single values keep their exact meaning for existing API clients.
        self.assertEqual(self.titles(purpose="rent"), ["Rent flat"])
        self.assertEqual(self.titles(purpose="lease"), ["Lease office"])
        self.assertEqual(self.titles(purpose="sale"), ["Buy flat"])
        # Unknown values are ignored, as before.
        self.assertEqual(len(self.titles(purpose="bogus")), 3)
        self.assertEqual(self.titles(purpose="rent,bogus"), ["Rent flat"])
