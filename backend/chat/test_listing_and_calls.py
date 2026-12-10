"""Listing chats (buyer <-> lister), blocking, and voice calls."""

from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APIClient

from dashboard.models import Notification
from properties.models import Property

from .models import Call, Conversation, Message
from .tests import BASE, ChatTestBase, client_for, make_user

CALLS = "/api/chat/calls/"
OFFER = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n"
ANSWER = "v=0\r\no=- 3 4 IN IP4 127.0.0.1\r\ns=-\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n"


class ListingChatTestBase(ChatTestBase):
    def start_listing(self, client=None, message="Is this still available?"):
        res = (client or self.a).post(
            BASE, {"property": self.listing.id, "with_lister": True, "message": message}, format="json")
        self.assertIn(res.status_code, (200, 201), res.content)
        return res.data


class ListingChatTests(ListingChatTestBase):
    def test_buyer_starts_chat_with_lister(self):
        data = self.start_listing()
        self.assertEqual(data["kind"], "listing")
        self.assertEqual(data["side"], "member")
        self.assertEqual(data["peer"], {"name": "Bob", "role": "lister"})
        conv = Conversation.objects.get(pk=data["id"])
        self.assertEqual(conv.counterpart, self.bob)
        # The lister is told, by display name only.
        note = Notification.objects.filter(user=self.bob).latest("id")
        self.assertIn("Alice", note.title)
        self.assertNotIn("alice@example.com", note.message)

    def test_lister_sees_and_answers_without_contact_details(self):
        conv_id = self.start_listing()["id"]
        listed = self.b.get(BASE).data["results"]
        self.assertEqual([c["id"] for c in listed], [conv_id])
        self.assertEqual(listed[0]["side"], "lister")
        self.assertEqual(listed[0]["unread"], 1)
        self.assertEqual(listed[0]["peer"], {"name": "Alice", "role": "enquirer"})
        self.assertNotIn("email", listed[0]["member"])

        res = self.b.post(f"{BASE}{conv_id}/messages/", {"body": "Yes it is."}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["sender_name"], "Bob")
        mine = self.a.get(BASE).data["results"][0]
        self.assertEqual(mine["unread"], 1)
        self.assertEqual(self.a.get(f"{BASE}unread/").data["messages"], 1)

    def test_second_chat_about_same_listing_reuses_conversation(self):
        first = self.start_listing()["id"]
        second = self.start_listing(message="Can I visit on Sunday?")
        self.assertEqual(second["id"], first)
        self.assertEqual(Message.objects.filter(conversation_id=first).count(), 2)

    def test_cannot_chat_about_own_listing(self):
        res = self.b.post(BASE, {"property": self.listing.id, "with_lister": True, "message": "hi"},
                          format="json")
        self.assertEqual(res.status_code, 400)

    def test_listing_on_hold_is_not_reachable(self):
        self.listing.moderation_hold = True
        self.listing.save(update_fields=["moderation_hold"])
        res = self.a.post(BASE, {"property": self.listing.id, "with_lister": True, "message": "hi"},
                          format="json")
        self.assertEqual(res.status_code, 404)

    def test_with_lister_requires_property(self):
        res = self.a.post(BASE, {"with_lister": True, "message": "hi"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_outsiders_and_support_cannot_read_listing_chat(self):
        conv_id = self.start_listing()["id"]
        carol = client_for(make_user("carol@example.com"))
        self.assertEqual(carol.get(f"{BASE}{conv_id}/").status_code, 404)
        # Listing chats are private to their two people, support included.
        self.assertEqual(self.s.get(f"{BASE}{conv_id}/messages/").status_code, 404)
        self.assertNotIn(conv_id, [c["id"] for c in self.s.get(f"{BASE}?scope=all").data["results"]])

    def test_block_stops_messages_and_only_blocker_unblocks(self):
        conv_id = self.start_listing()["id"]
        res = self.b.post(f"{BASE}{conv_id}/block/")
        self.assertTrue(res.data["blocked"])
        self.assertTrue(res.data["blocked_by_me"])
        self.assertEqual(self.a.post(f"{BASE}{conv_id}/messages/", {"body": "hello?"},
                                     format="json").status_code, 400)
        self.assertEqual(self.a.post(f"{BASE}{conv_id}/unblock/").status_code, 403)
        self.assertFalse(self.b.post(f"{BASE}{conv_id}/unblock/").data["blocked"])
        self.assertEqual(self.a.post(f"{BASE}{conv_id}/messages/", {"body": "hello"},
                                     format="json").status_code, 201)

    def test_support_chats_cannot_be_blocked(self):
        conv_id = self.start()["id"]
        self.assertEqual(self.a.post(f"{BASE}{conv_id}/block/").status_code, 400)

    def test_kind_filter(self):
        self.start()
        self.start_listing()
        kinds = {c["kind"] for c in self.a.get(f"{BASE}?kind=listing").data["results"]}
        self.assertEqual(kinds, {"listing"})


class CallTests(ListingChatTestBase):
    def setUp(self):
        super().setUp()
        self.conv_id = self.start_listing()["id"]

    def ring(self, client=None, conv_id=None):
        res = (client or self.a).post(f"{BASE}{conv_id or self.conv_id}/call/", {"offer": OFFER},
                                      format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def test_full_call_flow_writes_call_log(self):
        call = self.ring()
        self.assertEqual(call["status"], "ringing")
        self.assertEqual(call["role"], "caller")
        self.assertEqual(call["offer"], "")  # the caller doesn't need its own offer back

        incoming = self.b.get(f"{CALLS}incoming/").data["results"]
        self.assertEqual(len(incoming), 1)
        self.assertEqual(incoming[0]["peer_name"], "Alice")
        self.assertTrue(incoming[0]["offer"].startswith("v=0"))
        self.assertEqual(self.a.get(f"{CALLS}incoming/").data["results"], [])

        res = self.b.post(f"{CALLS}{call['id']}/answer/", {"answer": ANSWER}, format="json")
        self.assertEqual(res.data["status"], "active")
        seen = self.a.get(f"{CALLS}{call['id']}/").data
        self.assertEqual(seen["status"], "active")
        self.assertTrue(seen["answer"].startswith("v=0"))

        Call.objects.filter(pk=call["id"]).update(answered_at=timezone.now() - timedelta(seconds=75))
        self.assertEqual(self.a.post(f"{CALLS}{call['id']}/end/").data["status"], "ended")
        log = Message.objects.filter(conversation_id=self.conv_id).latest("id")
        self.assertEqual(log.kind, Message.KIND_CALL)
        self.assertEqual(log.body, "Voice call · 1 min 15 s")

    def test_second_answer_conflicts(self):
        call = self.ring()
        self.b.post(f"{CALLS}{call['id']}/answer/", {"answer": ANSWER}, format="json")
        res = self.b.post(f"{CALLS}{call['id']}/answer/", {"answer": ANSWER}, format="json")
        self.assertEqual(res.status_code, 409)

    def test_only_one_live_call_per_conversation(self):
        self.ring()
        res = self.b.post(f"{BASE}{self.conv_id}/call/", {"offer": OFFER}, format="json")
        self.assertEqual(res.status_code, 409)

    def test_caller_cannot_answer_and_outsider_sees_404(self):
        call = self.ring()
        self.assertEqual(self.a.post(f"{CALLS}{call['id']}/answer/", {"answer": ANSWER},
                                     format="json").status_code, 403)
        carol = client_for(make_user("carol@example.com"))
        self.assertEqual(carol.get(f"{CALLS}{call['id']}/").status_code, 404)
        self.assertEqual(carol.post(f"{CALLS}{call['id']}/end/").status_code, 404)

    def test_decline(self):
        call = self.ring()
        self.assertEqual(self.b.post(f"{CALLS}{call['id']}/decline/").data["status"], "declined")
        self.assertEqual(Message.objects.filter(conversation_id=self.conv_id).latest("id").body,
                         "Declined voice call")

    def test_unanswered_call_becomes_missed_and_notifies(self):
        call = self.ring()
        Call.objects.filter(pk=call["id"]).update(created_at=timezone.now() - timedelta(seconds=60))
        self.assertEqual(self.b.get(f"{CALLS}incoming/").data["results"], [])
        self.assertEqual(Call.objects.get(pk=call["id"]).status, "missed")
        self.assertTrue(Notification.objects.filter(user=self.bob, title="Missed voice call").exists())

    def test_cancel_before_answer(self):
        call = self.ring()
        self.assertEqual(self.a.post(f"{CALLS}{call['id']}/end/").data["status"], "cancelled")

    def test_dropped_call_ends(self):
        call = self.ring()
        self.b.post(f"{CALLS}{call['id']}/answer/", {"answer": ANSWER}, format="json")
        Call.objects.filter(pk=call["id"]).update(callee_seen_at=timezone.now() - timedelta(seconds=60))
        self.assertEqual(self.a.get(f"{CALLS}{call['id']}/").data["status"], "ended")

    def test_invalid_offer_rejected(self):
        res = self.a.post(f"{BASE}{self.conv_id}/call/", {"offer": "<script>"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_blocking_ends_live_call_and_prevents_new_ones(self):
        call = self.ring()
        self.b.post(f"{BASE}{self.conv_id}/block/")
        self.assertEqual(Call.objects.get(pk=call["id"]).status, "cancelled")
        res = self.a.post(f"{BASE}{self.conv_id}/call/", {"offer": OFFER}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_support_call_rings_for_any_admin_first_answer_wins(self):
        support_id = self.start()["id"]
        second_admin = client_for(make_user("support2@example.com", role="admin"))
        call = self.ring(conv_id=support_id)
        self.assertEqual(len(self.s.get(f"{CALLS}incoming/").data["results"]), 1)
        self.assertEqual(len(second_admin.get(f"{CALLS}incoming/").data["results"]), 1)
        incoming = self.s.get(f"{CALLS}incoming/").data["results"][0]
        self.assertEqual(incoming["peer_name"], "Alice")
        # One agent declining doesn't stop it ringing for the others.
        self.assertEqual(second_admin.post(f"{CALLS}{call['id']}/decline/").data["status"], "ringing")
        self.assertEqual(self.s.post(f"{CALLS}{call['id']}/answer/", {"answer": ANSWER},
                                     format="json").data["status"], "active")
        self.assertEqual(second_admin.post(f"{CALLS}{call['id']}/answer/", {"answer": ANSWER},
                                           format="json").status_code, 404)
        # The member sees the team name, not the agent's.
        self.assertEqual(self.a.get(f"{CALLS}{call['id']}/").data["peer_name"], "HOMLYO Support")

    def test_ice_servers(self):
        servers = self.a.get(f"{CALLS}ice-servers/").data["ice_servers"]
        self.assertTrue(servers and servers[0]["urls"])
        self.assertEqual(APIClient().get(f"{CALLS}ice-servers/").status_code, 401)

    def test_lister_can_call_back(self):
        call = self.ring(client=self.b)
        incoming = self.a.get(f"{CALLS}incoming/").data["results"]
        self.assertEqual([c["id"] for c in incoming], [call["id"]])
        self.assertEqual(incoming[0]["peer_name"], "Bob")


class PropertyIsolationTests(ListingChatTestBase):
    def test_listing_without_owner_cannot_be_chatted(self):
        orphan = Property.objects.create(
            owner=None, title="Orphan", description="d", location="x", city="Pune",
            state="Maharashtra", property_type="apartment", purpose="sale", price=1, area=1,
            bedrooms=1, bathrooms=1,
        )
        res = self.a.post(BASE, {"property": orphan.id, "with_lister": True, "message": "hi"},
                          format="json")
        self.assertEqual(res.status_code, 400)
