"""Listing insights: view counting and the lister's insights endpoint."""

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from dashboard.models import SavedProperty
from properties.models import PropertyDailyViews, PropertyEnquiry, SiteVisit
from properties.test_platform import LIST_URL, make_property, make_user

INSIGHTS_URL = f"{LIST_URL}insights/"


class ViewCountingTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = make_user("owner@example.com")
        self.viewer = make_user("viewer@example.com")
        self.prop = make_property(self.owner)
        self.client = APIClient()

    def views(self):
        row = PropertyDailyViews.objects.filter(property=self.prop, date=timezone.localdate()).first()
        return row.views if row else 0

    def test_counts_a_viewer_once_per_day(self):
        self.client.force_authenticate(self.viewer)
        for _ in range(3):
            self.assertEqual(self.client.get(f"{LIST_URL}{self.prop.id}/").status_code, 200)
        self.assertEqual(self.views(), 1)

    def test_guests_are_counted_by_anonymous_key(self):
        self.client.get(f"{LIST_URL}{self.prop.id}/", REMOTE_ADDR="10.1.1.1", HTTP_USER_AGENT="A")
        self.client.get(f"{LIST_URL}{self.prop.id}/", REMOTE_ADDR="10.1.1.1", HTTP_USER_AGENT="A")
        self.client.get(f"{LIST_URL}{self.prop.id}/", REMOTE_ADDR="10.2.2.2", HTTP_USER_AGENT="B")
        self.assertEqual(self.views(), 2)

    def test_owner_and_staff_views_are_not_counted(self):
        admin = make_user("admin@example.com", role="admin")
        admin.is_staff = True
        admin.save()
        for u in (self.owner, admin):
            self.client.force_authenticate(u)
            self.client.get(f"{LIST_URL}{self.prop.id}/")
        self.assertEqual(self.views(), 0)

    def test_no_viewer_identity_is_stored(self):
        self.client.force_authenticate(self.viewer)
        self.client.get(f"{LIST_URL}{self.prop.id}/")
        fields = {f.name for f in PropertyDailyViews._meta.get_fields()}
        self.assertEqual(fields, {"id", "property", "date", "views"})


class InsightsEndpointTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = make_user("owner@example.com")
        self.other = make_user("other@example.com")
        self.prop = make_property(self.owner, title="Mine")
        self.foreign = make_property(self.other, title="Not mine")
        self.client = APIClient()

    def test_requires_sign_in(self):
        self.assertEqual(self.client.get(INSIGHTS_URL).status_code, 401)

    def test_reports_only_the_callers_listings_with_counts(self):
        today = timezone.localdate()
        PropertyDailyViews.objects.create(property=self.prop, date=today, views=7)
        PropertyDailyViews.objects.create(property=self.foreign, date=today, views=99)
        SavedProperty.objects.create(user=self.other, property_id=self.prop.id)
        PropertyEnquiry.objects.create(property=self.prop, property_title="Mine", sender=self.other,
                                       recipient=self.owner, message="Is it available?")
        SiteVisit.objects.create(property=self.prop, property_title="Mine", visitor=self.other, owner=self.owner,
                                 preferred_date=today, preferred_slot="morning")
        self.client.force_authenticate(self.owner)
        data = self.client.get(INSIGHTS_URL).json()
        self.assertEqual([x["title"] for x in data["listings"]], ["Mine"])
        row = data["listings"][0]
        self.assertEqual((row["views_30d"], row["saves"], row["enquiries"], row["new_enquiries"], row["visits_requested"]),
                         (7, 1, 1, 1, 1))
        self.assertEqual(data["totals"]["views_30d"], 7)
        self.assertEqual(len(data["daily"]), data["window_days"])
        self.assertEqual(data["daily"][-1], {"date": today.isoformat(), "views": 7})

    def test_completeness_tips_point_at_missing_details(self):
        self.client.force_authenticate(self.owner)
        row = self.client.get(INSIGHTS_URL).json()["listings"][0]
        keys = {t["key"] for t in row["completeness"]["tips"]}
        self.assertIn("map", keys)
        self.assertIn("photo", keys)
        self.assertLess(row["completeness"]["score"], 100)
        self.prop.latitude, self.prop.longitude = 18.5, 73.8
        self.prop.save()
        row = self.client.get(INSIGHTS_URL).json()["listings"][0]
        self.assertNotIn("map", {t["key"] for t in row["completeness"]["tips"]})
