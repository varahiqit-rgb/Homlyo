"""Support chats reach the HOMLYO team.

Root cause of "my support message never gets a reply": nobody on the
support side was ever told a member was waiting (no notification for new
support messages, none for a missed support call). These tests pin the fix:
the assigned admin, or every active platform admin, is notified once per
unread batch and for missed support calls; members and listers never are.
"""

from datetime import timedelta

from django.utils import timezone

from dashboard.models import Notification

from .models import Call, Conversation
from .test_listing_and_calls import CALLS, OFFER, ListingChatTestBase
from .tests import BASE, client_for, make_user

TITLE = "New support chat message from"


def alerts(user):
    return Notification.objects.filter(user=user, title__startswith=TITLE)


class SupportTeamAlertTests(ListingChatTestBase):
    def setUp(self):
        super().setUp()
        self.admin2 = make_user("support2@example.com", role="admin")
        self.inactive_admin = make_user("old-admin@example.com", role="admin", is_active=False)

    def test_new_support_conversation_alerts_every_active_admin(self):
        self.start(message="Is my listing verified?")
        self.assertEqual(alerts(self.admin).count(), 1)
        self.assertEqual(alerts(self.admin2).count(), 1)
        self.assertEqual(alerts(self.inactive_admin).count(), 0)
        # Members, listers and legal experts are not the support team.
        for user in (self.alice, self.bob, self.legal):
            self.assertEqual(alerts(user).count(), 0)
        n = alerts(self.admin).get()
        self.assertIn("Alice", n.title)
        self.assertNotIn("alice@example.com", n.message)

    def test_one_alert_per_unread_batch(self):
        conv = self.start(message="First")
        self.a.post(f"{BASE}{conv['id']}/messages/", {"body": "Second"}, format="json")
        self.assertEqual(alerts(self.admin).count(), 1)
        # Support reads it -> the next member message alerts again.
        self.s.get(f"{BASE}{conv['id']}/")
        self.s.post(f"{BASE}{conv['id']}/read/")
        self.a.post(f"{BASE}{conv['id']}/messages/", {"body": "Third"}, format="json")
        self.assertEqual(alerts(self.admin).count(), 2)

    def test_assigned_admin_only(self):
        conv = self.start(message="First")
        self.s.post(f"{BASE}{conv['id']}/assign/", {"to": "me"}, format="json")
        self.s.post(f"{BASE}{conv['id']}/read/")
        Notification.objects.all().delete()
        self.a.post(f"{BASE}{conv['id']}/messages/", {"body": "Follow-up"}, format="json")
        self.assertEqual(alerts(self.admin).count(), 1)
        self.assertEqual(alerts(self.admin2).count(), 0)

    def test_staff_reply_does_not_alert_the_team(self):
        conv = self.start(message="First")
        Notification.objects.all().delete()
        self.s.post(f"{BASE}{conv['id']}/messages/", {"body": "Happy to help"}, format="json")
        self.assertEqual(alerts(self.admin).count() + alerts(self.admin2).count(), 0)
        self.assertTrue(Notification.objects.filter(user=self.alice, title="New reply from HOMLYO Support").exists())

    def test_listing_chats_never_alert_support(self):
        self.start_listing(message="Is it available?")
        self.assertEqual(alerts(self.admin).count() + alerts(self.admin2).count(), 0)
        self.assertTrue(Notification.objects.filter(user=self.bob, title__startswith="New chat message").exists())

    def test_admin_writing_own_support_chat_does_not_alert_self(self):
        self.start(client=self.s, message="Testing as a member")
        self.assertEqual(alerts(self.admin).count(), 0)
        self.assertEqual(alerts(self.admin2).count(), 1)

    def test_missed_support_call_notifies_the_team(self):
        conv = self.start(message="Can you call me?")
        res = self.a.post(f"{BASE}{conv['id']}/call/", {"offer": OFFER}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        Call.objects.filter(pk=res.data["id"]).update(created_at=timezone.now() - timedelta(seconds=60))
        client_for(self.admin2).get(f"{CALLS}incoming/")  # any poll expires it
        self.assertEqual(Call.objects.get(pk=res.data["id"]).status, "missed")
        for admin in (self.admin, self.admin2):
            self.assertTrue(Notification.objects.filter(user=admin, title="Missed voice call").exists())
        self.assertFalse(Notification.objects.filter(user=self.alice, title="Missed voice call").exists())
        self.assertEqual(Conversation.objects.get(pk=conv["id"]).messages.latest("id").body, "Missed voice call")
