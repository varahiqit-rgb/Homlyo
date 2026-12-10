"""Moderation hold: acting on a reported listing from the report."""

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from dashboard.models import Notification
from properties.models import ListingReport, Property
from properties.test_platform import LIST_URL, make_property, make_user


class ModerationHoldTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = make_user("owner@example.com")
        self.reporter = make_user("reporter@example.com")
        self.admin = make_user("admin@example.com", role="admin")
        self.admin.is_staff = True
        self.admin.save()
        self.prop = make_property(self.owner, title="Suspicious flat")
        self.report = ListingReport.objects.create(property=self.prop, property_title=self.prop.title,
                                                   reporter=self.reporter, reason="other", details="Fake photos")
        self.c = APIClient()
        self.url = f"/api/marketplace/admin/listing-reports/{self.report.id}/"

    def act(self, action, message=""):
        self.c.force_authenticate(self.admin)
        return self.c.post(self.url, {"action": action, "message": message}, format="json")

    def ids(self, user=None, **params):
        self.c.force_authenticate(user)
        r = self.c.get(LIST_URL, params)
        return {row["id"] for row in r.data["results"]}

    def test_hold_needs_a_message_and_admin(self):
        self.assertEqual(self.act("hold").status_code, 400)
        self.c.force_authenticate(self.owner)
        self.assertEqual(self.c.post(self.url, {"action": "hold", "message": "x"}, format="json").status_code, 403)

    def test_hold_hides_listing_from_public_but_not_owner_or_admin(self):
        r = self.act("hold", "Photos don't match the address.")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data["listing_on_hold"])
        self.assertEqual(r.data["status"], "reviewing")
        self.assertNotIn(self.prop.id, self.ids(None))
        self.assertNotIn(self.prop.id, self.ids(self.reporter))
        self.c.force_authenticate(None)
        self.assertEqual(self.c.get(f"{LIST_URL}{self.prop.id}/").status_code, 404)
        self.assertEqual(self.c.get(f"{LIST_URL}preview/").data, [])
        self.assertIn(self.prop.id, self.ids(self.owner))
        self.c.force_authenticate(self.owner)
        detail = self.c.get(f"{LIST_URL}{self.prop.id}/").data
        self.assertTrue(detail["moderation_hold"])
        self.assertEqual(detail["moderation_note"], "Photos don't match the address.")
        self.assertIn(self.prop.id, self.ids(self.admin))
        note = Notification.objects.filter(user=self.owner).latest("id")
        self.assertIn("on hold", note.title)
        self.assertNotIn("reporter", note.message.lower())

    def test_held_listing_cannot_be_contacted_by_others(self):
        self.act("hold", "Under review")
        self.c.force_authenticate(self.reporter)
        r = self.c.post(f"{LIST_URL}{self.prop.id}/contact/", {"message": "Hello, is this available?"}, format="json")
        self.assertEqual(r.status_code, 404)

    def test_release_restores_visibility(self):
        self.act("hold", "Under review")
        r = self.act("release")
        self.assertFalse(r.data["listing_on_hold"])
        self.assertIn(self.prop.id, self.ids(None))
        self.assertEqual(Property.objects.get(pk=self.prop.pk).moderation_note, "")

    def test_ask_owner_notifies_without_hiding(self):
        r = self.act("ask_owner", "Please add the correct locality.")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["listing_on_hold"])
        self.assertIn(self.prop.id, self.ids(None))
        self.assertTrue(Notification.objects.filter(user=self.owner, title="Please review your listing").exists())

    def test_owner_cannot_lift_a_hold_by_editing(self):
        self.act("hold", "Under review")
        self.c.force_authenticate(self.owner)
        self.c.patch(f"{LIST_URL}{self.prop.id}/", {"moderation_hold": False, "title": "Renamed"}, format="json")
        self.assertTrue(Property.objects.get(pk=self.prop.pk).moderation_hold)
