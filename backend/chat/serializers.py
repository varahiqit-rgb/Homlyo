from rest_framework import serializers

from properties.models import Property

from .models import MESSAGE_MAX_LENGTH, SDP_MAX_LENGTH, SUBJECT_MAX_LENGTH, Call, Conversation, Message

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
        fields = ["id", "kind", "body", "from_staff", "sender_name", "mine", "created_at"]
        read_only_fields = fields

    def _viewer(self):
        request = self.context.get("request")
        return getattr(request, "user", None)

    def get_mine(self, obj):
        viewer = self._viewer()
        return bool(viewer and obj.sender_id == viewer.id)

    def get_sender_name(self, obj):
        if obj.conversation.kind == Conversation.KIND_LISTING:
            return display_name(obj.sender)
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
    peer = serializers.SerializerMethodField()
    blocked = serializers.SerializerMethodField()
    blocked_by_me = serializers.SerializerMethodField()

    class Meta:
        model = Conversation
        fields = [
            "id", "kind", "subject", "status", "status_display", "property", "property_title",
            "unread", "last_message", "member", "assigned_to", "side", "peer",
            "blocked", "blocked_by_me", "last_message_at", "closed_at", "created_at",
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

    def _viewer_id(self):
        request = self.context.get("request")
        return getattr(getattr(request, "user", None), "id", None)

    def get_side(self, obj):
        viewer = self._viewer_id()
        if obj.user_id == viewer:
            return "member"
        return "lister" if obj.kind == Conversation.KIND_LISTING else "staff"

    def get_peer(self, obj):
        """Who the viewer is talking to: a display name only, never contact details."""
        viewer = self._viewer_id()
        if obj.kind == Conversation.KIND_LISTING:
            if obj.user_id == viewer:
                return {"name": display_name(obj.counterpart, "The lister"), "role": "lister"}
            return {"name": display_name(obj.user), "role": "enquirer"}
        if obj.user_id == viewer:
            return {"name": SUPPORT_NAME, "role": "support"}
        return {"name": display_name(obj.user), "role": "member"}

    def get_blocked(self, obj):
        return obj.blocked_by_id is not None

    def get_blocked_by_me(self, obj):
        return obj.blocked_by_id is not None and obj.blocked_by_id == self._viewer_id()


class ConversationCreateSerializer(serializers.Serializer):
    subject = serializers.CharField(max_length=SUBJECT_MAX_LENGTH, required=False, allow_blank=True)
    property = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    # True: chat with the property's lister instead of HOMLYO support.
    with_lister = serializers.BooleanField(required=False, default=False)
    message = serializers.CharField(max_length=MESSAGE_MAX_LENGTH * 2, trim_whitespace=False)

    def validate_subject(self, value):
        return " ".join((value or "").split())

    def validate_message(self, value):
        return clean_body(value)

    def validate_property(self, value):
        if value is None:
            return None
        prop = Property.objects.filter(pk=value).only("id", "title", "owner_id").first()
        if prop is None:
            raise serializers.ValidationError("That listing no longer exists.")
        return prop


    def validate(self, attrs):
        if attrs.get("with_lister") and not attrs.get("property"):
            raise serializers.ValidationError({"property": "Choose the listing to chat about."})
        return attrs


def clean_sdp(value):
    text = (value or "").strip()
    if not text.startswith("v=0") or len(text) > SDP_MAX_LENGTH:
        raise serializers.ValidationError("Not a valid call description.")
    return text + "\r\n" if not text.endswith("\n") else text


class CallOfferSerializer(serializers.Serializer):
    offer = serializers.CharField(max_length=SDP_MAX_LENGTH, trim_whitespace=False)

    def validate_offer(self, value):
        return clean_sdp(value)


class CallAnswerSerializer(serializers.Serializer):
    answer = serializers.CharField(max_length=SDP_MAX_LENGTH, trim_whitespace=False)

    def validate_answer(self, value):
        return clean_sdp(value)


class CallSerializer(serializers.ModelSerializer):
    """A call as one participant sees it. The caller gets the answer, the
    callee gets the offer; names only, never contact details."""

    role = serializers.SerializerMethodField()
    peer_name = serializers.SerializerMethodField()
    offer = serializers.SerializerMethodField()
    answer = serializers.SerializerMethodField()
    conversation = serializers.SerializerMethodField()
    duration_seconds = serializers.IntegerField(read_only=True)

    class Meta:
        model = Call
        fields = [
            "id", "status", "role", "peer_name", "conversation", "offer", "answer",
            "created_at", "answered_at", "ended_at", "duration_seconds",
        ]
        read_only_fields = fields

    def _is_caller(self, obj):
        request = self.context.get("request")
        return getattr(getattr(request, "user", None), "id", None) == obj.caller_id

    def get_role(self, obj):
        return "caller" if self._is_caller(obj) else "callee"

    def get_peer_name(self, obj):
        conv = obj.conversation
        if self._is_caller(obj):
            # The caller sees who they rang: the member, the lister, or the team.
            if obj.caller_second_side:
                return display_name(conv.user)
            if conv.kind == Conversation.KIND_SUPPORT:
                return SUPPORT_NAME
            return display_name(conv.counterpart, "The lister")
        # The callee sees who is ringing; members see the team name, not the agent's.
        if conv.kind == Conversation.KIND_SUPPORT and obj.caller_second_side:
            return SUPPORT_NAME
        return display_name(obj.caller)

    def get_offer(self, obj):
        return "" if self._is_caller(obj) else obj.offer

    def get_answer(self, obj):
        return obj.answer if self._is_caller(obj) else ""

    def get_conversation(self, obj):
        conv = obj.conversation
        return {"id": conv.id, "kind": conv.kind, "subject": conv.subject,
                "property_title": conv.property_title}
