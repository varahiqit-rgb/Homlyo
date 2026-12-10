"""HOMLYO-3 Property Finder detail filters (furnishing, availability,
possession date, facing, parking, amenities, negotiable, listed by)."""

from datetime import date

from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
from properties.models import Property

LIST_URL = "/api/properties/properties/"


class FinderDetailFilterTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user(
            username="o@example.com", email="o@example.com", password="x-Strong-Pass-1",
            name="Owner", is_verified=True,
        )
        cls.viewer = User.objects.create_user(
            username="v@example.com", email="v@example.com", password="x-Strong-Pass-1",
            name="Viewer", is_verified=True,
        )
        base = dict(owner=cls.owner, description="d", location="1 St", city="Pune",
                    state="Maharashtra", property_type="apartment", purpose="sale",
                    price=5000000, area=1000, bedrooms=2, bathrooms=2)
        cls.a = Property.objects.create(
            **base, title="A", furnishing="fully", facing="east", availability="ready",
            parking=2, price_negotiable=True, listed_by="owner",
            amenities=["lift", "gym", "visitor_parking"],
        )
        cls.b = Property.objects.create(
            **base, title="B", furnishing="semi", facing="north", availability="under_construction",
            available_from=date(2027, 6, 1), parking=1, listed_by="agent", amenities=["parking", "lift"],
        )
        cls.c = Property.objects.create(
            **base, title="C", furnishing="unfurnished", availability="under_construction",
            available_from=date(2028, 3, 1), amenities=[],
        )
        cls.legacy = Property.objects.create(**base, title="Legacy")  # no detail fields

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.viewer)

    def titles(self, query):
        res = self.client.get(f"{LIST_URL}?{query}&page_size=50")
        self.assertEqual(res.status_code, 200, res.content)
        return sorted(p["title"] for p in res.data["results"])

    def test_no_filter_returns_everything(self):
        self.assertEqual(self.titles("ordering=newest"), ["A", "B", "C", "Legacy"])

    def test_furnishing_single_and_multiple(self):
        self.assertEqual(self.titles("furnishing=fully"), ["A"])
        self.assertEqual(self.titles("furnishing=fully,semi"), ["A", "B"])
        self.assertEqual(self.titles("furnishing=fully,bogus"), ["A"])
        self.assertEqual(self.titles("furnishing=bogus"), [])

    def test_facing_and_listed_by(self):
        self.assertEqual(self.titles("facing=north,east"), ["A", "B"])
        self.assertEqual(self.titles("listed_by=agent"), ["B"])
        self.assertEqual(self.titles("listed_by=owner"), ["A", "C", "Legacy"])

    def test_availability_and_possession(self):
        self.assertEqual(self.titles("availability=ready"), ["A"])
        self.assertEqual(self.titles("availability=under_construction"), ["B", "C"])
        self.assertEqual(self.titles("possession_by=2027-12-31"), ["A", "B"])
        self.assertEqual(self.titles("possession_by=2030-01-01"), ["A", "B", "C"])
        self.assertEqual(self.titles("possession_by=not-a-date"), ["A", "B", "C", "Legacy"])

    def test_parking_and_negotiable(self):
        self.assertEqual(self.titles("min_parking=2"), ["A"])
        self.assertEqual(self.titles("min_parking=1"), ["A", "B"])
        self.assertEqual(self.titles("min_parking=0"), ["A", "B", "C", "Legacy"])
        self.assertEqual(self.titles("min_parking=-3"), ["A", "B", "C", "Legacy"])
        self.assertEqual(self.titles("negotiable=1"), ["A"])
        self.assertEqual(self.titles("negotiable=no"), ["A", "B", "C", "Legacy"])

    def test_amenities_all_of_and_exact_keys(self):
        self.assertEqual(self.titles("amenities=lift"), ["A", "B"])
        self.assertEqual(self.titles("amenities=lift,gym"), ["A"])
        # "parking" must not match "visitor_parking".
        self.assertEqual(self.titles("amenities=parking"), ["B"])
        self.assertEqual(self.titles("amenities=unknown_key"), [])
        self.assertEqual(self.titles("amenities=lift,unknown_key"), ["A", "B"])

    def test_combined_with_category_and_price(self):
        self.assertEqual(self.titles("category=buy&furnishing=semi,fully&amenities=lift"), ["A", "B"])
        self.assertEqual(self.titles("category=rent&furnishing=fully"), [])

    def test_injection_like_values_are_harmless(self):
        self.assertEqual(self.titles("amenities=%22%20OR%201%3D1--"), [])
        self.assertEqual(self.titles("furnishing=%27%3B%20DROP%20TABLE"), [])
