"""Homlyo-2 Phase 2: marketplace categories, Lease purpose, legacy "In Use".

Covers properties/categories.py, the ?category= / ?purpose= discovery
filters, the public Home Page preview (?category=&limit=) and category
counts, and backward compatibility for legacy purpose="use" listings.
"""

from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .categories import CATEGORY_KEYS, category_counts
from .models import Property
from .tests import EMAIL_OVERRIDE, LIST_URL, make_user, property_payload

PREVIEW_URL = f"{LIST_URL}preview/"
CATEGORIES_URL = f"{LIST_URL}categories/"


def make_property(owner, title, **fields):
    data = dict(
        property_type="apartment", purpose="sale", description="x" * 20, price=100,
        location="MG Road", city="Bengaluru", state="Karnataka", area=1000,
    )
    data.update(fields)
    return Property.objects.create(owner=owner, title=title, **data)


@override_settings(**EMAIL_OVERRIDE)
class CategoryFilterTests(TestCase):
    """Every category returns exactly the listings that belong to it."""

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("cat-owner@example.com")
        mk = lambda title, **f: make_property(self.owner, title, **f)  # noqa: E731
        self.sale_flat = mk("Sale flat", purpose="sale", property_type="apartment")
        self.rent_villa = mk("Rent villa", purpose="rent", property_type="villa")
        self.lease_office = mk("Lease office", purpose="lease", property_type="office")
        self.sale_shop = mk("Sale shop", purpose="sale", property_type="shop")
        self.legacy_commercial = mk("Old commercial", purpose="rent", property_type="commercial")
        self.sale_plot = mk("Sale plot", purpose="sale", property_type="plot")
        self.farm_land = mk("Farm land", purpose="sale", property_type="agricultural_land")
        self.new_project = mk("New tower", purpose="sale", is_new_project=True, project_name="Sky Tower")
        self.gated_villa = mk("Gated villa", purpose="rent", property_type="villa",
                              in_gated_community=True)
        self.both = mk("Gated new project", purpose="sale", is_new_project=True,
                       in_gated_community=True)
        # Legacy personal-use listings (created before Homlyo-2).
        self.use_house = mk("Use house", purpose="use", property_type="house")
        self.use_plot = mk("Use plot", purpose="use", property_type="plot")

    def ids(self, **params):
        resp = self.client.get(LIST_URL, {**params, "page_size": 100})
        self.assertEqual(resp.status_code, 200, resp.data)
        return {row["id"] for row in resp.data["results"]}

    def assertCategory(self, key, expected):
        self.assertEqual(self.ids(category=key), {p.id for p in expected}, key)

    def test_buy(self):
        self.assertCategory("buy", [self.sale_flat, self.sale_shop, self.sale_plot,
                                    self.farm_land, self.new_project, self.both])

    def test_rent(self):
        # Existing lease listings are shown under Rent now that Lease is not offered.
        self.assertCategory("rent", [self.rent_villa, self.legacy_commercial, self.gated_villa, self.lease_office])

    def test_lease(self):
        self.assertCategory("lease", [self.lease_office])

    def test_commercial_includes_original_and_new_commercial_types(self):
        self.assertCategory("commercial", [self.lease_office, self.sale_shop, self.legacy_commercial])

    def test_plots_and_lands_includes_legacy_use_plot(self):
        self.assertCategory("plots", [self.sale_plot, self.farm_land, self.use_plot])

    def test_new_projects(self):
        self.assertCategory("new_projects", [self.new_project, self.both])

    def test_gated_communities(self):
        self.assertCategory("gated", [self.gated_villa, self.both])

    def test_unknown_category_is_ignored(self):
        self.assertEqual(self.ids(category="nonsense"), self.ids())

    def test_purpose_filter_accepts_lease_and_legacy_use(self):
        self.assertEqual(self.ids(purpose="lease"), {self.lease_office.id})
        self.assertEqual(self.ids(purpose="use"), {self.use_house.id, self.use_plot.id})

    def test_category_combines_with_other_filters(self):
        self.assertEqual(self.ids(category="buy", property_type="plot"), {self.sale_plot.id})

    def test_legacy_use_listings_still_in_unfiltered_marketplace(self):
        ids = self.ids()
        self.assertIn(self.use_house.id, ids)
        self.assertIn(self.use_plot.id, ids)

    def test_category_counts_match_filters(self):
        counts = category_counts()
        self.assertEqual(set(counts), set(CATEGORY_KEYS))
        for key in CATEGORY_KEYS:
            self.assertEqual(counts[key], len(self.ids(category=key)), key)

    def test_list_rows_expose_category_fields(self):
        row = next(r for r in self.client.get(LIST_URL, {"category": "new_projects"}).data["results"]
                   if r["id"] == self.new_project.id)
        self.assertTrue(row["is_new_project"])
        self.assertEqual(row["project_name"], "Sky Tower")
        self.assertEqual(row["property_type_display"], "Apartment")


@override_settings(**EMAIL_OVERRIDE)
class HomePreviewAndCountsTests(TestCase):
    """Public, anonymous Home Page endpoints."""

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("preview-owner@example.com")
        for i in range(8):
            make_property(self.owner, f"Flat {i}", purpose="sale")
        lease = make_property(self.owner, "Office to lease", purpose="lease", property_type="office")
        # Rows created in the same instant tie on created_at; make the
        # newest one unambiguous.
        Property.objects.filter(id=lease.id).update(
            created_at=lease.created_at + timedelta(minutes=5)
        )

    def test_preview_default_limit_and_newest_first(self):
        data = self.client.get(PREVIEW_URL).data
        self.assertEqual(len(data), 6)
        self.assertEqual(data[0]["title"], "Office to lease")

    def test_preview_limit_12_and_invalid_limit_falls_back(self):
        self.assertEqual(len(self.client.get(PREVIEW_URL, {"limit": 12}).data), 9)
        self.assertEqual(len(self.client.get(PREVIEW_URL, {"limit": 500}).data), 6)
        self.assertEqual(len(self.client.get(PREVIEW_URL, {"limit": "abc"}).data), 6)

    def test_preview_by_category(self):
        data = self.client.get(PREVIEW_URL, {"category": "lease"}).data
        self.assertEqual([r["title"] for r in data], ["Office to lease"])
        self.assertEqual(data[0]["purpose_display"], "Lease")

    def test_preview_never_exposes_owner_or_verification_internals(self):
        row = self.client.get(PREVIEW_URL).data[0]
        for private in ("owner", "documents", "rejection_reason", "verification_timeline",
                        "aadhaar_last4", "masked_aadhaar", "description"):
            self.assertNotIn(private, row)
        for card_field in ("bedrooms", "bathrooms", "area", "created_at", "property_type_display"):
            self.assertIn(card_field, row)

    def test_categories_endpoint_is_public_with_counts(self):
        resp = self.client.get(CATEGORIES_URL)
        self.assertEqual(resp.status_code, 200)
        by_key = {c["key"]: c for c in resp.data}
        self.assertEqual(list(by_key), list(CATEGORY_KEYS))
        self.assertEqual(by_key["buy"]["count"], 8)
        self.assertEqual(by_key["lease"]["count"], 1)
        self.assertEqual(by_key["commercial"]["count"], 1)
        self.assertEqual(by_key["plots"]["label"], "Plots & Lands")

    def test_cached_counts_and_previews_refresh_after_a_listing_change(self):
        self.client.get(CATEGORIES_URL)
        self.client.get(PREVIEW_URL, {"category": "gated"})
        make_property(self.owner, "Gated flat", purpose="rent", in_gated_community=True)
        counts = {c["key"]: c["count"] for c in self.client.get(CATEGORIES_URL).data}
        self.assertEqual(counts["gated"], 1)
        titles = [r["title"] for r in self.client.get(PREVIEW_URL, {"category": "gated"}).data]
        self.assertEqual(titles, ["Gated flat"])

    def test_write_methods_are_not_allowed_on_public_endpoints(self):
        self.assertIn(self.client.post(CATEGORIES_URL, {}).status_code, (401, 403, 405))
        self.assertIn(self.client.post(PREVIEW_URL, {}).status_code, (401, 403, 405))


@override_settings(**EMAIL_OVERRIDE)
class PurposeAndCategoryWriteTests(TestCase):
    """Creating / editing listings with the new fields; legacy "use" rules."""

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("writer@example.com")
        self.other = make_user("stranger@example.com")
        self.client.force_authenticate(self.owner)

    def test_create_rent_new_project_in_gated_community(self):
        r = self.client.post(LIST_URL, property_payload(
            title="Rent tower", purpose="rent", property_type="office",
            is_new_project=True, in_gated_community=True, project_name="  Tech Park  ",
        ), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        p = Property.objects.get(id=r.data["id"])
        self.assertEqual((p.purpose, p.property_type), ("rent", "office"))
        self.assertTrue(p.is_new_project and p.in_gated_community)
        self.assertEqual(p.project_name, "Tech Park")

    def test_flags_default_to_false(self):
        r = self.client.post(LIST_URL, property_payload(title="Plain flat"), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertFalse(r.data["is_new_project"])
        self.assertFalse(r.data["in_gated_community"])
        self.assertEqual(r.data["project_name"], "")

    def test_every_property_type_is_accepted(self):
        # Deleted after each check: the 5-free-listings limit still applies.
        for value, _label in Property.PROPERTY_TYPES:
            r = self.client.post(LIST_URL, property_payload(title=f"T {value}", property_type=value),
                                 format="json")
            self.assertEqual(r.status_code, 201, (value, r.data))
            Property.objects.filter(id=r.data["id"]).delete()

    def test_unknown_purpose_and_type_are_rejected(self):
        r = self.client.post(LIST_URL, property_payload(title="Bad", purpose="swap"), format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post(LIST_URL, property_payload(title="Bad", property_type="castle"), format="json")
        self.assertEqual(r.status_code, 400)

    def test_legacy_use_listing_can_be_edited_without_changing_purpose(self):
        legacy = make_property(self.owner, "Legacy home", purpose="use", property_type="house")
        url = f"{LIST_URL}{legacy.id}/"
        r = self.client.patch(url, {"title": "Legacy home renamed"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        # Re-sending the unchanged legacy purpose (a full-form save) also works.
        r = self.client.patch(url, {"purpose": "use", "title": "Legacy home again"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        legacy.refresh_from_db()
        self.assertEqual(legacy.purpose, "use")
        self.assertEqual(r.data["purpose_display"], "Use")  # unchanged legacy label

    def test_legacy_use_listing_can_move_to_an_offered_purpose(self):
        legacy = make_property(self.owner, "Legacy to rent", purpose="use")
        r = self.client.patch(f"{LIST_URL}{legacy.id}/", {"purpose": "rent"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        legacy.refresh_from_db()
        self.assertEqual(legacy.purpose, "rent")
        # Lease is offered (under "Rent / Lease"), so it can be chosen too.
        other = make_property(self.owner, "Legacy to lease", purpose="use")
        r = self.client.patch(f"{LIST_URL}{other.id}/", {"purpose": "lease"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        # ...but nothing can move back to personal use.
        r = self.client.patch(f"{LIST_URL}{other.id}/", {"purpose": "use"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_cannot_switch_an_offered_listing_to_personal_use(self):
        listing = make_property(self.owner, "Sale flat", purpose="sale")
        r = self.client.patch(f"{LIST_URL}{listing.id}/", {"purpose": "use"}, format="json")
        self.assertEqual(r.status_code, 400)
        listing.refresh_from_db()
        self.assertEqual(listing.purpose, "sale")

    def test_other_users_cannot_change_category_flags(self):
        listing = make_property(self.owner, "Owner flat")
        self.client.force_authenticate(self.other)
        r = self.client.patch(f"{LIST_URL}{listing.id}/", {"in_gated_community": True}, format="json")
        self.assertIn(r.status_code, (403, 404))
        listing.refresh_from_db()
        self.assertFalse(listing.in_gated_community)

    def test_anonymous_cannot_create(self):
        self.client.force_authenticate(None)
        r = self.client.post(LIST_URL, property_payload(title="Anon"), format="json")
        self.assertIn(r.status_code, (401, 403))
