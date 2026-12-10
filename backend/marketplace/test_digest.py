"""E-mail digests for saved searches (opt-in, one e-mail per user per period)."""

import io
from datetime import timedelta

from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from marketplace.models import SavedSearch
from properties.test_platform import make_property, make_user

URL = "/api/marketplace/saved-searches/"


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", EMAIL_DELIVERY="immediate_retry")
class DigestTests(TestCase):
    def setUp(self):
        self.owner = make_user("owner@example.com")
        self.user = make_user("buyer@example.com")
        self.user.email_verified = True
        self.user.save()
        self.c = APIClient()
        self.c.force_authenticate(self.user)

    def make_search(self, name, freq, **params):
        r = self.c.post(URL, {"name": name, "params": params or {"city": "Pune"}, "email_frequency": freq}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        SavedSearch.objects.filter(pk=r.data["id"]).update(last_checked_at=timezone.now() - timedelta(hours=1))
        return SavedSearch.objects.get(pk=r.data["id"])

    def run_alerts(self):
        call_command("send_saved_search_alerts", stdout=io.StringIO())

    def test_default_is_no_email(self):
        r = self.c.post(URL, {"name": "Pune", "params": {"city": "Pune"}}, format="json")
        self.assertEqual(r.data["email_frequency"], "off")
        SavedSearch.objects.update(last_checked_at=timezone.now() - timedelta(hours=1))
        make_property(self.owner)
        self.run_alerts()
        self.assertEqual(len(mail.outbox), 0)

    def test_one_digest_per_user_covering_all_due_searches(self):
        self.make_search("Pune flats", "daily", city="Pune")
        self.make_search("Any sale", "weekly", purpose="sale")
        make_property(self.owner)
        self.run_alerts()
        self.assertEqual(len(mail.outbox), 1)
        body = mail.outbox[0].body
        self.assertIn("Pune flats", body)
        self.assertIn("Any sale", body)
        self.assertEqual(mail.outbox[0].to, ["buyer@example.com"])
        self.assertTrue(all(s.email_pending_count == 0 for s in SavedSearch.objects.all()))

    def test_daily_digest_waits_for_the_period_then_accumulates(self):
        search = self.make_search("Pune flats", "daily")
        first = make_property(self.owner)
        self.run_alerts()
        self.assertEqual(len(mail.outbox), 1)
        # A new match an hour later is held until a day has passed.
        second = make_property(self.owner)
        SavedSearch.objects.filter(pk=search.pk).update(last_checked_at=first.created_at)
        self.run_alerts()
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(SavedSearch.objects.get(pk=search.pk).email_pending_count, 1)
        SavedSearch.objects.filter(pk=search.pk).update(last_emailed_at=timezone.now() - timedelta(days=1, minutes=1))
        self.run_alerts()
        self.assertEqual(len(mail.outbox), 2)

    def test_unverified_address_gets_no_email(self):
        self.user.email_verified = False
        self.user.save()
        self.make_search("Pune flats", "daily")
        make_property(self.owner)
        self.run_alerts()
        self.assertEqual(len(mail.outbox), 0)

    def test_rejects_unknown_frequency(self):
        r = self.c.post(URL, {"name": "x", "params": {"city": "Pune"}, "email_frequency": "hourly"}, format="json")
        self.assertEqual(r.status_code, 400)
