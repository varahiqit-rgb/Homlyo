"""Live Chat: permissions, isolation, polling, read state and validation."""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from dashboard.models import Notification
from properties.models import Property

from .models import MAX_OPEN_CONVERSATIONS, MESSAGE_MAX_LENGTH, Conversation, Message

BASE = "/api/chat/conversations/"


def make_user(email, role="user", **extra):
    return User.objects.create_user(
        username=email, email=email, password="x-Strong-Pass-1",
        name=email.split("@")[0].title(), role=role, is_verified=True, **extra,
    )


def client_for(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


class ChatTestBase(TestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com")
        self.bob = make_user("bob@example.com")
        self.admin = make_user("support@example.com", role="admin")
        self.legal = make_user("legal@example.com", role="legal_expert")
        self.a = client_for(self.alice)
        self.b = client_for(self.bob)
        self.s = client_for(self.admin)
        self.listing = Property.objects.create(
            owner=self.bob, title="Sea-view flat", description="d", location="1 St",
            city="Chennai", state="Tamil Nadu", property_type="apartment", purpose="sale",
            price=5000000, area=1000, bedrooms=2, bathrooms=2,
        )

    def start(self, client=None, **payload):
        payload.setdefault("message", "Hello, I need help.")
        res = (client or self.a).post(BASE, payload, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data


class CreateAndListTests(ChatTestBase):
    def test_anonymous_is_rejected(self):
        self.assertEqual(APIClient().get(BASE).status_code, 401)
        self.assertEqual(APIClient().post(BASE, {"message": "hi"}).status_code, 401)

    def test_create_general_conversation(self):
        data = self.start(subject="  Need   help  ")
        self.assertEqual(data["subject"], "Need help")
        self.assertEqual(data["status"], "open")
        self.assertEqual(data["unread"], 0)
        self.assertEqual(data["side"], "member")
        self.assertEqual(data["last_message"]["preview"], "Hello, I need help.")
        conv = Conversation.objects.get(pk=data["id"])
        self.assertEqual(conv.user, self.alice)
        self.assertEqual(conv.messages.count(), 1)
        self.assertFalse(conv.messages.get().from_staff)

    def test_default_subject(self):
        self.assertEqual(self.start()["subject"], "General question")

    def test_create_about_listing_snapshots_title(self):
        data = self.start(property=self.listing.id)
        self.assertEqual(data["property"]["id"], self.listing.id)
        self.assertEqual(data["subject"], "About: Sea-view flat")
        self.listing.delete()
        conv = Conversation.objects.get(pk=data["id"])
        self.assertIsNone(conv.property)
        self.assertEqual(conv.property_title, "Sea-view flat")

    def test_unknown_listing_rejected(self):
        res = self.a.post(BASE, {"message": "hi", "property": 999999}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("property", res.data["errors"])

    def test_message_validation(self):
        for body in ["", "   \n  "]:
            res = self.a.post(BASE, {"message": body}, format="json")
            self.assertEqual(res.status_code, 400, body)
        res = self.a.post(BASE, {"message": "x" * (MESSAGE_MAX_LENGTH + 1)}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.a.post(BASE, {"message": "x" * MESSAGE_MAX_LENGTH}, format="json")
        self.assertEqual(res.status_code, 201)

    def test_html_is_stored_verbatim_as_text(self):
        data = self.start(message="<script>alert(1)</script> <b>hi</b>")
        res = self.a.get(f"{BASE}{data['id']}/messages/")
        self.assertEqual(res.data["results"][0]["body"], "<script>alert(1)</script> <b>hi</b>")
        self.assertEqual(res["Content-Type"], "application/json")

    def test_open_conversation_cap(self):
        for _ in range(MAX_OPEN_CONVERSATIONS):
            self.start()
        res = self.a.post(BASE, {"message": "one more"}, format="json")
        self.assertEqual(res.status_code, 400)
        Conversation.objects.filter(user=self.alice).update(status="closed")
        self.start()

    def test_list_only_own(self):
        mine = self.start()
        self.start(client=self.b, message="Bob here")
        res = self.a.get(BASE)
        self.assertEqual(res.status_code, 200)
        self.assertEqual([c["id"] for c in res.data["results"]], [mine["id"]])
        self.assertNotIn("email", res.data["results"][0]["member"])
        self.assertIsNone(res.data["results"][0]["assigned_to"])

    def test_scope_all_requires_platform_admin(self):
        self.start()
        self.assertEqual(self.a.get(BASE + "?scope=all").status_code, 403)
        self.assertEqual(client_for(self.legal).get(BASE + "?scope=all").status_code, 403)
        staffish = make_user("staff@example.com", is_staff=True)
        self.assertEqual(client_for(staffish).get(BASE + "?scope=all").status_code, 403)
        unverified_admin = make_user("ua@example.com", role="admin")
        unverified_admin.is_verified = False
        unverified_admin.save()
        self.assertEqual(client_for(unverified_admin).get(BASE + "?scope=all").status_code, 403)
        res = self.s.get(BASE + "?scope=all")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["count"], 1)
        self.assertEqual(res.data["results"][0]["member"]["email"], "alice@example.com")

    def test_list_filters_and_search(self):
        one = self.start(subject="Plot papers")
        two = self.start(subject="Rent query", message="Is the villa still free?")
        self.a.post(f"{BASE}{one['id']}/close/")
        ids = lambda r: [c["id"] for c in r.data["results"]]  # noqa: E731
        self.assertEqual(ids(self.a.get(BASE + "?status=closed")), [one["id"]])
        self.assertEqual(ids(self.a.get(BASE + "?status=open")), [two["id"]])
        self.assertEqual(ids(self.a.get(BASE + "?q=villa")), [two["id"]])
        self.assertEqual(ids(self.a.get(BASE + "?q=plot")), [one["id"]])
        self.assertEqual(ids(self.s.get(BASE + "?scope=all&q=alice@")), [two["id"], one["id"]])


class IsolationTests(ChatTestBase):
    """Another member's conversation is invisible: always 404."""

    def test_cross_user_access_is_404(self):
        conv = self.start()
        url = f"{BASE}{conv['id']}/"
        for method, path, body in [
            ("get", url, None),
            ("get", url + "messages/", None),
            ("post", url + "messages/", {"body": "intrude"}),
            ("post", url + "read/", None),
            ("post", url + "close/", None),
            ("post", url + "reopen/", None),
            ("post", url + "assign/", {"to": "me"}),
        ]:
            res = getattr(self.b, method)(path, body, format="json")
            self.assertEqual(res.status_code, 404, f"{method} {path}")
            res = getattr(client_for(self.legal), method)(path, body, format="json")
            self.assertEqual(res.status_code, 404, f"legal {method} {path}")
        self.assertEqual(Message.objects.count(), 1)

    def test_no_update_or_delete_verbs(self):
        conv = self.start()
        url = f"{BASE}{conv['id']}/"
        self.assertEqual(self.a.patch(url, {"status": "closed"}, format="json").status_code, 405)
        self.assertEqual(self.a.delete(url).status_code, 405)
        self.assertEqual(self.s.delete(url).status_code, 405)

    def test_member_cannot_assign(self):
        conv = self.start()
        res = self.a.post(f"{BASE}{conv['id']}/assign/", {"to": "me"}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_member_cannot_forge_staff_flag(self):
        conv = self.start()
        self.a.post(f"{BASE}{conv['id']}/messages/", {"body": "hi", "from_staff": True}, format="json")
        self.assertFalse(Message.objects.filter(from_staff=True).exists())


class MessagingTests(ChatTestBase):
    def test_reply_flow_unread_and_notifications(self):
        conv = self.start()
        url = f"{BASE}{conv['id']}/"

        # Support sees it waiting.
        badge = self.s.get(BASE + "unread/").data
        self.assertEqual(badge["support_waiting"], 1)
        self.assertEqual(badge["support_unassigned"], 1)
        listed = self.s.get(BASE + "?scope=all&unread=1").data["results"]
        self.assertEqual(listed[0]["unread"], 1)
        self.assertEqual(listed[0]["side"], "staff")

        res = self.s.post(url + "messages/", {"body": "Happy to help!"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertTrue(res.data["from_staff"])
        self.assertTrue(res.data["mine"])
        self.assertEqual(res.data["sender_name"], "Support")  # staff sees the agent
        conv_obj = Conversation.objects.get(pk=conv["id"])
        self.assertEqual(conv_obj.assigned_to, self.admin)
        self.assertEqual(self.s.get(BASE + "unread/").data["support_waiting"], 0)

        # Member: one unread, one notification, team name only.
        self.assertEqual(self.a.get(BASE + "unread/").data,
                         {"conversations": 1, "messages": 1, "open": 1})
        self.assertNotIn("support_waiting", self.a.get(BASE + "unread/").data)
        msgs = self.a.get(url + "messages/").data["results"]
        self.assertEqual(msgs[-1]["sender_name"], "HOMLYO Support")
        self.assertFalse(msgs[-1]["mine"])
        self.assertEqual(Notification.objects.filter(user=self.alice).count(), 1)

        # A second unread reply does not add another notification.
        self.s.post(url + "messages/", {"body": "Anything else?"}, format="json")
        self.assertEqual(Notification.objects.filter(user=self.alice).count(), 1)
        self.assertEqual(self.a.get(BASE + "unread/").data["messages"], 2)

        res = self.a.post(url + "read/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.a.get(BASE + "unread/").data["messages"], 0)
        self.assertEqual(self.a.get(BASE).data["results"][0]["unread"], 0)

        # After reading, the next reply notifies again.
        self.s.post(url + "messages/", {"body": "Following up"}, format="json")
        self.assertEqual(Notification.objects.filter(user=self.alice).count(), 2)

    def test_polling_after(self):
        conv = self.start()
        url = f"{BASE}{conv['id']}/messages/"
        first = self.a.get(url).data
        last_id = first["results"][-1]["id"]
        self.assertEqual(self.a.get(url + f"?after={last_id}").data["results"], [])
        self.s.post(url, {"body": "Reply"}, format="json")
        new = self.a.get(url + f"?after={last_id}").data["results"]
        self.assertEqual([m["body"] for m in new], ["Reply"])
        self.assertEqual(self.a.get(url + "?after=abc").status_code, 400)
        self.assertEqual(len(self.a.get(url + "?after=-5").data["results"]), 2)

    def test_initial_page_is_latest_fifty(self):
        conv = self.start()
        c = Conversation.objects.get(pk=conv["id"])
        Message.objects.bulk_create([
            Message(conversation=c, sender=self.alice, body=f"m{i}") for i in range(60)
        ])
        data = self.a.get(f"{BASE}{conv['id']}/messages/").data
        self.assertEqual(len(data["results"]), 50)
        self.assertTrue(data["has_more"])
        self.assertEqual(data["results"][-1]["body"], "m59")

    def test_closed_conversation_blocks_messages_until_reopened(self):
        conv = self.start()
        url = f"{BASE}{conv['id']}/"
        res = self.a.post(url + "close/")
        self.assertEqual(res.data["status"], "closed")
        self.assertIsNotNone(res.data["closed_at"])
        self.assertEqual(self.a.post(url + "messages/", {"body": "x"}, format="json").status_code, 400)
        self.assertEqual(self.s.post(url + "messages/", {"body": "x"}, format="json").status_code, 400)
        res = self.a.post(url + "reopen/")
        self.assertEqual(res.data["status"], "open")
        self.assertEqual(self.a.post(url + "messages/", {"body": "back"}, format="json").status_code, 201)

    def test_staff_can_close_and_assign(self):
        conv = self.start()
        url = f"{BASE}{conv['id']}/"
        res = self.s.post(url + "assign/", {"to": "me"}, format="json")
        self.assertEqual(res.data["assigned_to"]["id"], self.admin.id)
        mine = self.s.get(BASE + "?scope=all&assigned=me").data["results"]
        self.assertEqual(len(mine), 1)
        self.assertEqual(self.s.get(BASE + "?scope=all&assigned=none").data["count"], 0)
        self.assertEqual(self.s.post(url + "assign/", {"to": 5}, format="json").status_code, 400)
        res = self.s.post(url + "assign/", {"to": None}, format="json")
        self.assertIsNone(res.data["assigned_to"])
        self.assertEqual(self.s.post(url + "close/").data["status"], "closed")

    def test_admin_own_conversation_is_member_side(self):
        conv = self.start(client=self.s)
        url = f"{BASE}{conv['id']}/"
        res = self.s.post(url + "messages/", {"body": "my own question"}, format="json")
        self.assertFalse(res.data["from_staff"])
        self.assertEqual(self.s.post(url + "assign/", {"to": "me"}, format="json").status_code, 403)
        other_admin = client_for(make_user("ops@example.com", role="admin"))
        res = other_admin.post(url + "messages/", {"body": "answer"}, format="json")
        self.assertTrue(res.data["from_staff"])
        # An admin's own conversation is not counted as waiting for that admin.
        self.assertNotIn(conv["id"], [c["id"] for c in self.s.get(BASE + "?scope=all&unread=1").data["results"]])


@override_settings(REST_FRAMEWORK={
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.ScopedRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {"chat_poll": "3/min", "chat_send": "2/min"},
    "EXCEPTION_HANDLER": "config.exceptions.secure_exception_handler",
})
class ThrottleTests(ChatTestBase):
    def setUp(self):
        super().setUp()
        from django.core.cache import cache
        cache.clear()

    def test_send_and_poll_are_throttled_separately(self):
        from unittest import mock

        from rest_framework.settings import api_settings
        from rest_framework.throttling import ScopedRateThrottle
        api_settings.reload()
        patcher = mock.patch.object(ScopedRateThrottle, "THROTTLE_RATES",
                                    {"chat_poll": "3/min", "chat_send": "2/min"})
        patcher.start()
        try:
            self.start()
            conv = self.start()
            self.assertEqual(self.a.post(BASE, {"message": "third"}, format="json").status_code, 429)
            url = f"{BASE}{conv['id']}/messages/"
            codes = [self.a.get(url).status_code for _ in range(4)]
            self.assertEqual(codes, [200, 200, 200, 429])
        finally:
            patcher.stop()
            api_settings.reload()
