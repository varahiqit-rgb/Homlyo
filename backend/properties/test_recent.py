"""Homlyo-3: Home Page "Recently listed" endpoint (newest per category)."""

from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Property
from .test_categories import make_property
from .tests import EMAIL_OVERRIDE, LIST_URL, make_user
from .views import RECENT_PER_CATEGORY

RECENT_URL = f"{LIST_URL}recent/"


@override_settings(**EMAIL_OVERRIDE)
class RecentListingsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("recent-owner@example.com")
        self.now = timezone.now()
        self.n = 0

    def mk(self, title, **fields):
        """Each new listing is one hour newer than the previous one."""
        self.n += 1
        prop = make_property(self.owner, title, **fields)
        Property.objects.filter(pk=prop.pk).update(created_at=self.now - timedelta(days=30) + timedelta(hours=self.n))
        return prop

    def get(self):
        resp = self.client.get(RECENT_URL)
        self.assertEqual(resp.status_code, 200, resp.data)
        return resp.data

    def test_public_and_empty(self):
        data = self.get()
        self.assertEqual(data["per_category"], RECENT_PER_CATEGORY)
        self.assertEqual(data["latest"], [])
        self.assertEqual(data["categories"], [])

    def test_latest_is_the_newest_five_newest_first(self):
        made = [self.mk(f"Flat {i}") for i in range(8)]
        data = self.get()
        self.assertEqual([r["id"] for r in data["latest"]], [p.id for p in reversed(made)][:5])

    def test_up_to_five_per_category_and_only_categories_with_listings(self):
        rents = [self.mk(f"Rent {i}", purpose="rent") for i in range(7)]
        plot = self.mk("Plot", purpose="sale", property_type="plot")
        data = self.get()
        groups = {g["key"]: g for g in data["categories"]}
        # buy (the plot is for sale), rent, plots - nothing else.
        self.assertEqual(set(groups), {"buy", "rent", "plots"})
        self.assertEqual([g["key"] for g in data["categories"]], ["buy", "rent", "plots"])
        self.assertEqual(groups["rent"]["count"], 7)
        self.assertEqual([r["id"] for r in groups["rent"]["results"]], [p.id for p in reversed(rents)][:5])
        self.assertEqual([r["id"] for r in groups["plots"]["results"]], [plot.id])
        self.assertEqual(groups["plots"]["label"], "Plots & Lands")

    def test_flags_put_a_listing_in_several_categories(self):
        p = self.mk("Gated new tower", purpose="sale", is_new_project=True, in_gated_community=True)
        keys = {g["key"] for g in self.get()["categories"] if p.id in [r["id"] for r in g["results"]]}
        self.assertEqual(keys, {"buy", "new_projects", "gated"})

    def test_rows_use_the_minimal_public_card_fields(self):
        self.mk("Flat")
        row = self.get()["latest"][0]
        for private in ("owner", "owner_email", "contact_phone", "contact_email", "documents"):
            self.assertNotIn(private, row)
        for field in ("id", "title", "price", "city", "image", "created_at"):
            self.assertIn(field, row)

    def test_cache_is_cleared_when_a_listing_is_added(self):
        self.mk("First")
        self.assertEqual(len(self.get()["latest"]), 1)
        self.mk("Second")
        self.assertEqual(len(self.get()["latest"]), 2)

    def test_only_get_is_allowed(self):
        self.assertIn(self.client.post(RECENT_URL, {}).status_code, (401, 403, 405))
