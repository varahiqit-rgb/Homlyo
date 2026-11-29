"""India-only marketplace used by users from any country: geography filters,
currency display, image variants and query-count guards."""

import io
import shutil
import tempfile

from django.core.cache import cache
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from accounts.models import User
from .india import normalize_pincode, normalize_state
from .models import Property

LIST_URL = "/api/properties/properties/"
EMAIL = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")


def make_user(email, mobile, country):
    return User.objects.create_user(
        username=email, email=email, mobile=mobile, phone_country=country,
        password="S3curePass!x9", is_verified=True, email_verified=True, phone_verified=True,
    )


def make_property(owner, **kw):
    data = dict(
        owner=owner, title="Lake View Flat", property_type="apartment", purpose="sale",
        description="Bright flat", price=7500000, location="Lake Road", locality="Indiranagar",
        city="Bengaluru", state="Karnataka", pincode="560038", area=1100,
    )
    data.update(kw)
    return Property.objects.create(**data)


class IndiaGeographyTests(TestCase):
    def test_state_normalisation(self):
        for raw, expected in (("KA", "Karnataka"), ("karnataka", "Karnataka"),
                              ("Orissa", "Odisha"), ("new delhi", "Delhi"),
                              ("  tamil   nadu ", "Tamil Nadu"), ("Texas", None)):
            self.assertEqual(normalize_state(raw), expected, raw)

    def test_pincode_normalisation(self):
        self.assertEqual(normalize_pincode("560 038"), "560038")
        self.assertEqual(normalize_pincode(""), "")
        for bad in ("012345", "56003", "5600381", "ABCDEF"):
            self.assertIsNone(normalize_pincode(bad), bad)


@override_settings(**EMAIL)
class InternationalBuyerTests(TestCase):
    """A buyer registered abroad searches, views, filters and contacts an
    Indian owner exactly like a domestic user."""

    def setUp(self):
        cache.clear()
        self.owner = make_user("owner@example.in", "+919812345670", "IN")
        self.buyer = make_user("buyer@example.co.uk", "+447400123456", "GB")
        self.client = APIClient()
        self.client.force_authenticate(self.buyer)
        self.blr = make_property(self.owner)
        self.hyd = make_property(self.owner, title="Hitech Villa", city="Hyderabad",
                                 state="Telangana", locality="Gachibowli", pincode="500032",
                                 price=15000000, purpose="rent")
        self.pune = make_property(self.owner, title="Kothrud Plot", city="pune",
                                  state="Maharashtra", locality="Kothrud", pincode="411038",
                                  price=3000000)

    def ids(self, query=""):
        r = self.client.get(f"{LIST_URL}?{query}")
        self.assertEqual(r.status_code, 200, r.data)
        return {row["id"] for row in r.data["results"]}

    def test_filters_by_state_city_locality_and_pincode(self):
        self.assertEqual(self.ids("state=Karnataka"), {self.blr.id})
        self.assertEqual(self.ids("state=TG"), {self.hyd.id})              # ISO code
        self.assertEqual(self.ids("city=Pune"), {self.pune.id})            # case-insensitive
        self.assertEqual(self.ids("locality=gachi"), {self.hyd.id})
        self.assertEqual(self.ids("pincode=560038"), {self.blr.id})
        self.assertEqual(self.ids("pincode=500"), {self.hyd.id})           # region prefix
        self.assertEqual(self.ids("location=411038"), {self.pune.id})
        self.assertEqual(self.ids("state=Maharashtra&purpose=rent"), set())

    def test_ordering_by_price(self):
        r = self.client.get(f"{LIST_URL}?ordering=price_asc")
        self.assertEqual([row["id"] for row in r.data["results"]],
                         [self.pune.id, self.blr.id, self.hyd.id])

    def test_detail_and_contact_owner(self):
        r = self.client.get(f"{LIST_URL}{self.blr.id}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data["locality"], r.data["pincode"]), ("Indiranagar", "560038"))
        # no private owner data leaks to the foreign buyer
        self.assertNotIn("mobile", str(r.data))
        self.assertNotIn("masked_aadhaar", {k for k, v in r.data.items() if v})
        r = self.client.post(f"{LIST_URL}{self.blr.id}/contact/",
                             {"message": "Is this available for an NRI buyer?"}, format="json")
        self.assertEqual(r.status_code, 200)

    def test_location_facets(self):
        r = APIClient().get(f"{LIST_URL}locations/")
        self.assertEqual(r.status_code, 200)
        states = {s["name"]: s for s in r.data["states"]}
        self.assertEqual(len(states), 36)                   # 28 states + 8 UTs
        self.assertEqual(states["Karnataka"]["count"], 1)
        self.assertEqual(states["Maharashtra"]["cities"], [{"name": "Pune", "count": 1}])

    def test_location_facets_cache_is_invalidated_on_new_listing(self):
        APIClient().get(f"{LIST_URL}locations/")
        make_property(self.owner, city="Mysuru", pincode="570001")
        r = APIClient().get(f"{LIST_URL}locations/")
        ka = next(s for s in r.data["states"] if s["name"] == "Karnataka")
        self.assertEqual(ka["count"], 2)


@override_settings(**EMAIL)
class ListingValidationTests(TestCase):
    def setUp(self):
        self.user = make_user("lister@example.com", "+12015550177", "US")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def payload(self, **kw):
        data = {"title": "Garden Home", "property_type": "house", "purpose": "sale",
                "description": "Quiet lane", "price": "4500000", "location": "2nd Cross",
                "locality": "Jayanagar", "city": "Bengaluru", "state": "KA",
                "pincode": "560 041", "area": "900"}
        data.update(kw)
        return data

    def test_foreign_user_lists_indian_property_and_values_are_normalised(self):
        r = self.client.post(LIST_URL, self.payload(), format="json")
        self.assertEqual(r.status_code, 201, r.data)
        prop = Property.objects.get(pk=r.data["id"])
        self.assertEqual((prop.state, prop.pincode), ("Karnataka", "560041"))

    def test_non_indian_state_and_bad_pincode_are_rejected(self):
        r = self.client.post(LIST_URL, self.payload(state="California"), format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("India", str(r.data))
        r = self.client.post(LIST_URL, self.payload(pincode="90210"), format="json")
        self.assertEqual(r.status_code, 400)

    def test_legacy_state_value_survives_unrelated_edit(self):
        prop = make_property(self.user, state="Old Region Name")
        r = self.client.patch(f"{LIST_URL}{prop.id}/",
                              {"title": "Renamed home", "state": "Old Region Name"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)


class CurrencyDisplayTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_disabled_by_default(self):
        r = APIClient().get(f"{LIST_URL}exchange-rates/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual((r.data["base"], r.data["enabled"]), ("INR", False))

    @override_settings(EXCHANGE_RATES={"PROVIDER": "static", "STATIC": "USD=0.012,GBP=0.0094,bad",
                                       "CURRENCIES": ["USD", "GBP"], "CACHE_SECONDS": 60})
    def test_static_rates_never_touch_stored_prices(self):
        owner = make_user("o2@example.com", "+919812345671", "IN")
        prop = make_property(owner, price=5000000)
        r = APIClient().get(f"{LIST_URL}exchange-rates/")
        self.assertTrue(r.data["enabled"])
        self.assertTrue(r.data["indicative"])
        self.assertEqual(r.data["rates"], {"GBP": "0.0094", "USD": "0.012"})
        prop.refresh_from_db()
        self.assertEqual(prop.price, 5000000)
        detail = APIClient().get(f"{LIST_URL}{prop.id}/")
        self.assertEqual(detail.data["price"], "5000000.00")      # always INR


class ImageVariantTests(TestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self._ov = override_settings(MEDIA_ROOT=self.media, **EMAIL)
        self._ov.enable()
        self.user = make_user("img@example.com", "+919812345672", "IN")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def tearDown(self):
        self._ov.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def jpeg(self, size=(1600, 1000)):
        from PIL import Image

        buf = io.BytesIO()
        Image.new("RGB", size, (30, 120, 200)).save(buf, format="JPEG")
        buf.seek(0)
        buf.name = "house.jpg"
        return buf

    def test_upload_creates_responsive_variants_and_cleanup_removes_them(self):
        payload = {"title": "Photo Home", "property_type": "house", "purpose": "sale",
                   "description": "x", "price": "100000", "location": "A", "city": "Goa",
                   "state": "Goa", "area": "10", "image": self.jpeg()}
        with self.captureOnCommitCallbacks(execute=True):
            r = self.client.post(LIST_URL, payload, format="multipart")
        self.assertEqual(r.status_code, 201, r.data)
        prop = Property.objects.get(pk=r.data["id"])
        v = prop.image_variants
        self.assertEqual((v["width"], v["height"]), (1600, 1000))
        self.assertEqual([e["w"] for e in v["webp"]], [400, 800, 1200])
        storage = prop.image.storage
        for e in v["webp"] + v["avif"]:
            self.assertTrue(storage.exists(e["path"]), e["path"])
            self.assertTrue(storage.size(e["path"]) < storage.size(prop.image.name))

        listing = self.client.get(LIST_URL).data["results"][0]
        self.assertIn("400w", listing["image_sources"]["webp"])
        self.assertEqual(listing["image_sources"]["width"], 1600)

        paths = [e["path"] for e in v["webp"] + v["avif"]]
        with self.captureOnCommitCallbacks(execute=True):
            self.client.delete(f"{LIST_URL}{prop.id}/")
        for path in paths:
            self.assertFalse(storage.exists(path), path)

    def test_small_image_is_never_upscaled(self):
        prop = make_property(self.user)
        from django.core.files.base import ContentFile

        prop.image.save("tiny.jpg", ContentFile(self.jpeg((300, 200)).getvalue()))
        prop.refresh_from_db()
        self.assertEqual([e["w"] for e in prop.image_variants["webp"]], [300])


@override_settings(**EMAIL)
class QueryCountTests(TestCase):
    """Listing cost must not grow with the number of rows (no N+1)."""

    def setUp(self):
        self.owner = make_user("qc@example.com", "+919812345673", "IN")
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def count(self, url):
        with CaptureQueriesContext(connection) as ctx:
            r = self.client.get(url)
        self.assertEqual(r.status_code, 200)
        return len(ctx.captured_queries)

    def test_property_list_is_constant(self):
        make_property(self.owner)
        few = self.count(LIST_URL)
        for i in range(15):
            make_property(self.owner, title=f"Home {i}")
        self.assertEqual(self.count(LIST_URL), few)

    def test_visit_list_is_constant(self):
        from datetime import date, time, timedelta

        from security.models import SecurityOrder, SecurityPlan, SecurityVisit

        plan = SecurityPlan.objects.create(name="Basic", price=1000, duration_months=1)

        def add_visit(n):
            prop = make_property(self.owner, title=f"V{n}")
            order = SecurityOrder.objects.create(user=self.owner, plan=plan, property_id=prop.id,
                                                 amount=1000, status="active", order_id=f"SEC-QC{n:04d}",
                                                 payment_status="paid")
            SecurityVisit.objects.create(security_order=order, visit_date=date.today() + timedelta(days=1),
                                         start_time=time(10), end_time=time(11))

        add_visit(0)
        url = "/api/security/visits/"
        few = self.count(url)
        for n in range(1, 8):
            add_visit(n)
        self.assertEqual(self.count(url), few)
        row = self.client.get(url).data
        row = (row["results"] if isinstance(row, dict) else row)[0]
        self.assertEqual(row["time_zone"], "Asia/Kolkata")
