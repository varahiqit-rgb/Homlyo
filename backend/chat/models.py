"""Live Chat between a member and the HOMLYO support team.

A ``Conversation`` belongs to one member (``user``). The support side is any
platform administrator (``User.can_access_admin_panel``). Messages are plain
text; they are never rendered as HTML by the API or the frontend.

Read state is one "last read message id" per side, so unread counts are a
single indexed comparison and polling stays cheap.
"""

from django.conf import settings
from django.db import models

MESSAGE_MAX_LENGTH = 2000
SUBJECT_MAX_LENGTH = 120
MAX_OPEN_CONVERSATIONS = 20


class Conversation(models.Model):
    STATUS_OPEN = "open"
    STATUS_CLOSED = "closed"
    STATUS_CHOICES = [(STATUS_OPEN, "Open"), (STATUS_CLOSED, "Closed")]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="chat_conversations",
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
        ]

    def __str__(self):
        return f"Conversation #{self.pk} ({self.get_status_display()})"


class Message(models.Model):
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
    body = models.TextField(max_length=MESSAGE_MAX_LENGTH)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        indexes = [
            models.Index(fields=["conversation", "id"], name="chat_msg_conv_id"),
        ]

    def __str__(self):
        return f"Message #{self.pk} in conversation #{self.conversation_id}"
