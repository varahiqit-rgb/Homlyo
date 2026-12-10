"""Platform additions: map position, video link, listing reports, site visits."""

import io
from datetime import timedelta

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from dashboard.models import Notification
from marketplace.models import ProfessionalProfile, SavedSearch
from properties.models import ListingReport, Property, SiteVisit

LIST_URL = "/api/properties/properties/"


def make_user(email, role="user"):
    return User.objects.create_user(username=email, email=email, password="x-Strong-Pass-1",
                                    name=email.split("@")[0].title(), role=role, is_verified=True)


def make_property(owner, **kw):
    data = dict(owner=owner, title="Quiet 2BHK", description="d", property_type="apartment",
                purpose="sale", price=5000000, location="Main Rd", city="Pune",
                state="Maharashtra", area=1000, bedrooms=2)
    data.update(kw)
    return Property.objects.create(**data)


class GeoVideoTests(TestCase):
    def setUp(self):
        self.owner = make_user("owner@example.com")
        self.c = APIClient()
        self.c.force_authenticate(self.owner)
        self.p = make_property(self.owner)

    def patch(self, **data):
        return self.c.patch(f"{LIST_URL}{self.p.id}/", data, format="json")

    def test_coordinates_within_india_are_saved_and_public(self):
        r = self.patch(latitude="18.520430", longitude="73.856743")
        self.assertEqual(r.status_code, 200, r.data)
        anon = APIClient().get(f"{LIST_URL}?city=Pune")
        row = anon.data["results"][0]
        self.assertEqual(row["latitude"], "18.520430")

    def test_coordinates_outside_india_or_half_given_are_rejected(self):
        self.assertEqual(self.patch(latitude="51.5", longitude="-0.12").status_code, 400)
        self.assertEqual(self.patch(latitude="18.5").status_code, 400)

    def test_video_url_only_https_youtube_or_vimeo(self):
        self.assertEqual(self.patch(video_url="https://www.youtube.com/watch?v=abc").status_code, 200)
        self.assertEqual(self.patch(video_url="https://vimeo.com/123").status_code, 200)
        for bad in ("http://youtube.com/watch?v=a", "https://evil.example/v",
                    "javascript:alert(1)", "https://youtube.com.evil.example/x"):
            self.assertEqual(self.patch(video_url=bad).status_code, 400, bad)

    def test_builder_listing_requires_name(self):
        self.assertEqual(self.patch(listed_by="builder").status_code, 400)
        self.assertEqual(self.patch(listed_by="builder", agent_name="Acme Homes").status_code, 200)

    def member(self):
        c = APIClient()
        c.force_authenticate(make_user("member@example.com"))
        return c

    def test_owner_mini_never_exposes_contact_details(self):
        self.assertNotIn("owner", APIClient().get(f"{LIST_URL}{self.p.id}/").data)  # guests
        r = self.member().get(f"{LIST_URL}{self.p.id}/")
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("owner", r.data)              # other members too
        self.assertIsNone(r.data["verified_professional"])

    def test_only_verified_professional_badge_is_shown(self):
        prof = ProfessionalProfile.objects.create(user=self.owner, kind="agent",
                                                  display_name="Owner Realty", city="Pune")
        m = self.member()
        r = m.get(f"{LIST_URL}{self.p.id}/")
        self.assertIsNone(r.data["verified_professional"])
        prof.status = "verified"
        prof.save()
        r = m.get(f"{LIST_URL}{self.p.id}/")
        self.assertEqual(r.data["verified_professional"]["display_name"], "Owner Realty")
        row = APIClient().get(LIST_URL).data["results"][0]
        self.assertEqual(row["verified_professional"]["kind"], "agent")


class ListingReportTests(TestCase):
    def setUp(self):
        self.owner = make_user("owner@example.com")
        self.user = make_user("buyer@example.com")
        self.admin = make_user("admin@example.com", role="admin")
        self.p = make_property(self.owner)
        self.c = APIClient()
        self.c.force_authenticate(self.user)
        self.url = f"{LIST_URL}{self.p.id}/report/"

    def test_guest_cannot_report(self):
        self.assertEqual(APIClient().post(self.url, {"reason": "fraud"}, format="json").status_code, 401)

    def test_report_once_then_admin_resolves_and_reporter_is_notified(self):
        r = self.c.post(self.url, {"reason": "fraud", "details": "Asked for advance"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self.c.post(self.url, {"reason": "fraud"}, format="json").status_code, 400)
        # Owner gets no notification naming the reporter.
        self.assertFalse(Notification.objects.filter(user=self.owner).exists())
        a = APIClient()
        a.force_authenticate(self.admin)
        lst = a.get("/api/marketplace/admin/listing-reports/?status=open")
        self.assertEqual(lst.data["count"], 1)
        rid = lst.data["results"][0]["id"]
        self.assertEqual(a.patch(f"/api/marketplace/admin/listing-reports/{rid}/",
                                 {"status": "resolved"}, format="json").status_code, 400)
        r = a.patch(f"/api/marketplace/admin/listing-reports/{rid}/",
                    {"status": "resolved", "resolution_note": "Listing removed"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(Notification.objects.filter(user=self.user, title__icontains="report").exists())

    def test_other_reason_requires_details_and_own_listing_blocked(self):
        self.assertEqual(self.c.post(self.url, {"reason": "other"}, format="json").status_code, 400)
        o = APIClient()
        o.force_authenticate(self.owner)
        self.assertEqual(o.post(self.url, {"reason": "fraud"}, format="json").status_code, 400)

    def test_non_admin_cannot_list_reports(self):
        self.assertEqual(self.c.get("/api/marketplace/admin/listing-reports/").status_code, 403)


class SiteVisitTests(TestCase):
    def setUp(self):
        self.owner = make_user("owner@example.com")
        self.visitor = make_user("visitor@example.com")
        self.stranger = make_user("stranger@example.com")
        self.p = make_property(self.owner)
        self.v = APIClient()
        self.v.force_authenticate(self.visitor)
        self.o = APIClient()
        self.o.force_authenticate(self.owner)
        self.day = (timezone.localdate() + timedelta(days=3)).isoformat()

    def request_visit(self, **kw):
        data = {"preferred_date": self.day, "preferred_slot": "morning", **kw}
        return self.v.post(f"{LIST_URL}{self.p.id}/visits/", data, format="json")

    def test_full_flow_request_confirm_complete(self):
        r = self.request_visit(note="Weekend works too")
        self.assertEqual(r.status_code, 201, r.data)
        vid = r.data["id"]
        self.assertEqual(r.data["role"], "visitor")
        self.assertNotIn("email", str(r.data["other_party"]))
        self.assertTrue(Notification.objects.filter(user=self.owner, title__icontains="Site visit").exists())
        self.assertEqual(self.request_visit().status_code, 400)  # one active request
        # visitor can't confirm their own request
        self.assertEqual(self.v.post(f"/api/properties/visits/{vid}/confirm/").status_code, 403)
        r = self.o.post(f"/api/properties/visits/{vid}/confirm/", {"confirmed_time": "10:30"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "confirmed")
        self.assertTrue(Notification.objects.filter(user=self.visitor, message__icontains="10:30").exists())
        self.assertEqual(self.o.post(f"/api/properties/visits/{vid}/complete/").data["status"], "completed")
        self.assertEqual(self.v.post(f"/api/properties/visits/{vid}/cancel/").status_code, 400)

    def test_stranger_cannot_see_or_act(self):
        vid = self.request_visit().data["id"]
        s = APIClient()
        s.force_authenticate(self.stranger)
        self.assertEqual(s.get(f"/api/properties/visits/{vid}/").status_code, 404)
        self.assertEqual(s.post(f"/api/properties/visits/{vid}/confirm/").status_code, 404)
        self.assertEqual(s.get("/api/properties/visits/").data["count"], 0)

    def test_date_rules_and_own_listing(self):
        past = (timezone.localdate() - timedelta(days=1)).isoformat()
        self.assertEqual(self.request_visit(preferred_date=past).status_code, 400)
        far = (timezone.localdate() + timedelta(days=90)).isoformat()
        self.assertEqual(self.request_visit(preferred_date=far).status_code, 400)
        r = self.o.post(f"{LIST_URL}{self.p.id}/visits/",
                        {"preferred_date": self.day, "preferred_slot": "morning"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_unavailable_listing_and_role_filter(self):
        self.request_visit()
        self.assertEqual(self.o.get("/api/properties/visits/?role=owner").data["count"], 1)
        self.assertEqual(self.o.get("/api/properties/visits/?role=visitor").data["count"], 0)
        self.p.status = "sold"
        self.p.save()
        self.v.post(f"/api/properties/visits/{SiteVisit.objects.get().id}/cancel/")
        self.assertEqual(self.request_visit().status_code, 400)


class SavedSearchAlertTests(TestCase):
    def setUp(self):
        self.owner = make_user("owner@example.com")
        self.user = make_user("buyer@example.com")
        self.c = APIClient()
        self.c.force_authenticate(self.user)

    def test_params_whitelisted_and_limit(self):
        r = self.c.post("/api/marketplace/saved-searches/",
                        {"name": "Pune flats", "params": {"city": "Pune", "mine": "1", "queue": "verification"}},
                        format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["params"], {"city": "Pune"})
        self.assertEqual(self.c.post("/api/marketplace/saved-searches/",
                                     {"name": "x", "params": {"mine": "1"}}, format="json").status_code, 400)

    def test_alert_command_counts_only_new_matching_listings(self):
        self.c.post("/api/marketplace/saved-searches/",
                    {"name": "Pune flats", "params": {"city": "Pune", "purpose": "sale"}}, format="json")
        search = SavedSearch.objects.get()
        SavedSearch.objects.filter(pk=search.pk).update(last_checked_at=timezone.now() - timedelta(hours=1))
        make_property(self.owner)                         # match
        make_property(self.owner, city="Nagpur")          # no match
        make_property(self.owner, purpose="rent")         # no match
        make_property(self.user)                          # own listing ignored
        call_command("send_saved_search_alerts", stdout=io.StringIO())
        n = Notification.objects.get(user=self.user)
        self.assertIn("1 new listing", n.message)
        call_command("send_saved_search_alerts", stdout=io.StringIO())
        self.assertEqual(Notification.objects.filter(user=self.user).count(), 1)  # idempotent

    def test_other_users_searches_hidden(self):
        SavedSearch.objects.create(user=self.owner, name="theirs", params={"city": "Pune"})
        self.assertEqual(self.c.get("/api/marketplace/saved-searches/").data, [])
