"""Public area statistics computed from live listings."""

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from properties.test_platform import LIST_URL, make_property, make_user

URL = f"{LIST_URL}area-stats/"


class AreaStatsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = make_user("owner@example.com")
        self.c = APIClient()

    def test_requires_a_city(self):
        self.assertEqual(self.c.get(URL).status_code, 400)

    def test_withholds_prices_below_the_minimum_sample(self):
        make_property(self.owner, city="Pune", locality="Baner", price=6000000, area=1000)
        make_property(self.owner, city="Pune", locality="Baner", price=8000000, area=1000)
        data = self.c.get(URL, {"city": "pune"}).data
        self.assertEqual(data["count"], 2)
        self.assertEqual(data["sale_per_sqft"], {"sample": 2})
        self.assertEqual(data["city"], "Pune")

    def test_median_low_high_and_locality_filter(self):
        for price in (5000000, 6000000, 9000000):
            make_property(self.owner, city="Pune", locality="Baner", price=price, area=1000)
        make_property(self.owner, city="Pune", locality="Wakad", price=4000000, area=1000)
        make_property(self.owner, city="Mumbai", locality="Baner", price=1, area=1)
        data = self.c.get(URL, {"city": "pune", "locality": "baner"}).data
        self.assertEqual(data["count"], 3)
        self.assertEqual(data["sale_per_sqft"], {"sample": 3, "median": 6000, "low": 5000, "high": 9000})
        self.assertEqual({l["name"] for l in data["localities"]}, {"Baner", "Wakad"})

    def test_listings_on_hold_are_excluded(self):
        make_property(self.owner, city="Pune", moderation_hold=True)
        self.assertEqual(self.c.get(URL, {"city": "Pune"}).data["count"], 0)

    def test_slugs_are_accepted(self):
        make_property(self.owner, city="Navi Mumbai", locality="Vashi")
        self.assertEqual(self.c.get(URL, {"city": "navi-mumbai", "locality": "vashi"}).data["count"], 1)
