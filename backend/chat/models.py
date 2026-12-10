"""Live Chat and voice calls.

Two kinds of conversation:

* ``support``: a member (``user``) and the HOMLYO support team. The support
  side is any platform administrator (``User.can_access_admin_panel``).
* ``listing``: a member (``user``, the enquirer) and the person who listed a
  property (``counterpart``, its owner / agent / builder). Neither side ever
  sees the other's e-mail or phone number; only display names.

``Message.from_staff`` means "written by the second side": the support team
in a support conversation, the lister in a listing conversation. Messages
are plain text; they are never rendered as HTML by the API or the frontend.

Read state is one "last read message id" per side, so unread counts are a
single indexed comparison and polling stays cheap.
"""

from django.conf import settings
from django.db import models

MESSAGE_MAX_LENGTH = 2000
SUBJECT_MAX_LENGTH = 120
MAX_OPEN_CONVERSATIONS = 20


class Conversation(models.Model):
    KIND_SUPPORT = "support"
    KIND_LISTING = "listing"
    KIND_CHOICES = [(KIND_SUPPORT, "HOMLYO support"), (KIND_LISTING, "Listing")]

    STATUS_OPEN = "open"
    STATUS_CLOSED = "closed"
    STATUS_CHOICES = [(STATUS_OPEN, "Open"), (STATUS_CLOSED, "Closed")]

    kind = models.CharField(max_length=10, choices=KIND_CHOICES, default=KIND_SUPPORT, db_index=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="chat_conversations",
    )
    # Listing conversations only: the lister (the property's owner account).
    counterpart = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True,
        related_name="chat_conversations_as_lister",
    )
    # Either participant of a listing conversation can block it: no new
    # messages or calls until the person who blocked it unblocks.
    blocked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="blocked_chat_conversations",
    )
    # Optional listing the member is asking about. SET_NULL + a title
    # snapshot so deleting a listing keeps the conversation readable.
    property = models.ForeignKey(
        "properties.Property", on_delete=models.SET_NULL, null=True, blank=True,
        related_name="chat_conversations",
    )
    property_title = models.CharField(max_length=200, blank=True, default="")
    subject = models.CharField(max_length=SUBJECT_MAX_LENGTH, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_OPEN)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="assigned_chat_conversations",
    )
    user_last_read_id = models.PositiveBigIntegerField(default=0)
    staff_last_read_id = models.PositiveBigIntegerField(default=0)
    last_message_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-last_message_at", "-id"]
        indexes = [
            models.Index(fields=["user", "-last_message_at"], name="chat_conv_user_recent"),
            models.Index(fields=["status", "-last_message_at"], name="chat_conv_status_recent"),
            models.Index(fields=["counterpart", "-last_message_at"], name="chat_conv_lister_recent"),
        ]

    def __str__(self):
        return f"Conversation #{self.pk} ({self.get_status_display()})"


class Message(models.Model):
    KIND_TEXT = "text"
    KIND_CALL = "call"  # call log line ("Missed voice call", "Voice call · 3 min")
    KIND_CHOICES = [(KIND_TEXT, "Text"), (KIND_CALL, "Call log")]

    conversation = models.ForeignKey(
        Conversation, on_delete=models.CASCADE, related_name="messages",
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="chat_messages",
    )
    # True when written by the support side. Stored, so a later role change
    # never rewrites who said what.
    from_staff = models.BooleanField(default=False)
    kind = models.CharField(max_length=10, choices=KIND_CHOICES, default=KIND_TEXT)
    body = models.TextField(max_length=MESSAGE_MAX_LENGTH)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        indexes = [
            models.Index(fields=["conversation", "id"], name="chat_msg_conv_id"),
        ]

    def __str__(self):
        return f"Message #{self.pk} in conversation #{self.conversation_id}"


# Session descriptions are a few KB; anything far bigger is not a real one.
SDP_MAX_LENGTH = 20000
RING_SECONDS = 45          # unanswered after this -> missed
STALE_CALL_SECONDS = 30    # a side not heard from for this long -> call ended


class Call(models.Model):
    """One voice call inside a conversation (WebRTC, audio only).

    Signalling goes through the REST API: the caller posts an SDP offer with
    its ICE candidates already gathered, the callee posts the answer. Audio
    then flows browser to browser (through a TURN relay only when one is
    configured and needed); it never passes through this server and is
    never recorded.
    """

    STATUS_RINGING = "ringing"
    STATUS_ACTIVE = "active"
    STATUS_ENDED = "ended"
    STATUS_DECLINED = "declined"
    STATUS_MISSED = "missed"
    STATUS_CANCELLED = "cancelled"
    STATUS_CHOICES = [
        (STATUS_RINGING, "Ringing"), (STATUS_ACTIVE, "In progress"), (STATUS_ENDED, "Ended"),
        (STATUS_DECLINED, "Declined"), (STATUS_MISSED, "Missed"), (STATUS_CANCELLED, "Cancelled"),
    ]
    LIVE = (STATUS_RINGING, STATUS_ACTIVE)

    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="calls")
    caller = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="chat_calls_made",
    )
    # True when the caller is the conversation's second side (support / lister).
    caller_second_side = models.BooleanField(default=False)
    answered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="chat_calls_answered",
    )
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_RINGING, db_index=True)
    offer = models.TextField(max_length=SDP_MAX_LENGTH)
    answer = models.TextField(max_length=SDP_MAX_LENGTH, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    caller_seen_at = models.DateTimeField(null=True, blank=True)
    callee_seen_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["status", "created_at"], name="chat_call_status_created")]

    def __str__(self):
        return f"Call #{self.pk} ({self.get_status_display()})"

    @property
    def duration_seconds(self):
        if self.answered_at and self.ended_at:
            return max(int((self.ended_at - self.answered_at).total_seconds()), 0)
        return 0
