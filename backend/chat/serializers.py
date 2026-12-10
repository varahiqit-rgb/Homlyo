from rest_framework import serializers

from properties.models import Property

from .models import MESSAGE_MAX_LENGTH, SUBJECT_MAX_LENGTH, Conversation, Message

SUPPORT_NAME = "HOMLYO Support"


def display_name(user, fallback="A HOMLYO member"):
    if user is None:
        return fallback
    return (getattr(user, "name", "") or "").strip() or fallback


def clean_body(value):
    """Trim; reject empty / whitespace-only. Stored verbatim as plain text."""
    text = (value or "").replace("\r\n", "\n").strip()
    if not text:
        raise serializers.ValidationError("Write a message first.")
    if len(text) > MESSAGE_MAX_LENGTH:
        raise serializers.ValidationError(
            f"Messages can be at most {MESSAGE_MAX_LENGTH} characters."
        )
    return text


class MessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.SerializerMethodField()
    mine = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = ["id", "body", "from_staff", "sender_name", "mine", "created_at"]
        read_only_fields = fields

    def _viewer(self):
        request = self.context.get("request")
        return getattr(request, "user", None)

    def get_mine(self, obj):
        viewer = self._viewer()
        return bool(viewer and obj.sender_id == viewer.id)

    def get_sender_name(self, obj):
        if obj.from_staff:
            # Members see the team name; the support team sees who answered.
            if self.context.get("staff_view"):
                return display_name(obj.sender, SUPPORT_NAME)
            return SUPPORT_NAME
        return display_name(obj.sender)


class MessageCreateSerializer(serializers.Serializer):
    body = serializers.CharField(max_length=MESSAGE_MAX_LENGTH * 2, trim_whitespace=False)

    def validate_body(self, value):
        return clean_body(value)


class ConversationSerializer(serializers.ModelSerializer):
    """A conversation as listed for its member or the support team.

    ``unread`` counts messages from the *other* side newer than the viewer's
    read marker (annotated by the view). Member contact details appear only
    in the staff view.
    """

    status_display = serializers.CharField(source="get_status_display", read_only=True)
    property = serializers.SerializerMethodField()
    unread = serializers.IntegerField(read_only=True, default=0)
    last_message = serializers.SerializerMethodField()
    member = serializers.SerializerMethodField()
    assigned_to = serializers.SerializerMethodField()
    side = serializers.SerializerMethodField()

    class Meta:
        model = Conversation
        fields = [
            "id", "subject", "status", "status_display", "property", "property_title",
            "unread", "last_message", "member", "assigned_to", "side",
            "last_message_at", "closed_at", "created_at",
        ]
        read_only_fields = fields

    def get_property(self, obj):
        prop = obj.property
        if prop is None:
            return None
        return {"id": prop.id, "title": prop.title, "city": prop.city}

    def get_last_message(self, obj):
        msg = getattr(obj, "_last_message", None)
        if msg is None:
            return None
        body = msg.body
        return {
            "id": msg.id,
            "preview": body if len(body) <= 140 else body[:139] + "…",
            "from_staff": msg.from_staff,
            "created_at": msg.created_at,
        }

    def get_member(self, obj):
        data = {"name": display_name(obj.user)}
        if self.context.get("staff_view"):
            data["id"] = obj.user_id
            data["email"] = obj.user.email
        return data

    def get_assigned_to(self, obj):
        if not self.context.get("staff_view") or obj.assigned_to is None:
            return None
        return {"id": obj.assigned_to_id, "name": display_name(obj.assigned_to, SUPPORT_NAME)}

    def get_side(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return "member" if user is not None and obj.user_id == user.id else "staff"


class ConversationCreateSerializer(serializers.Serializer):
    subject = serializers.CharField(max_length=SUBJECT_MAX_LENGTH, required=False, allow_blank=True)
    property = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    message = serializers.CharField(max_length=MESSAGE_MAX_LENGTH * 2, trim_whitespace=False)

    def validate_subject(self, value):
        return " ".join((value or "").split())

    def validate_message(self, value):
        return clean_body(value)

    def validate_property(self, value):
        if value is None:
            return None
        prop = Property.objects.filter(pk=value).only("id", "title").first()
        if prop is None:
            raise serializers.ValidationError("That listing no longer exists.")
        return prop
