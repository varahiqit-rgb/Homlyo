"""Live Chat + voice call API (REST + short polling).

    GET  /api/chat/conversations/                 own conversations (staff: ?scope=all)
    POST /api/chat/conversations/                 start one {subject?, property?, message}
    GET  /api/chat/conversations/{id}/
    GET  /api/chat/conversations/{id}/messages/?after=<id>
    POST /api/chat/conversations/{id}/messages/   {body}
    POST /api/chat/conversations/{id}/read/
    POST /api/chat/conversations/{id}/close/ | reopen/
    POST /api/chat/conversations/{id}/assign/     staff only {to: "me" | null}
    GET  /api/chat/conversations/unread/          badge counts
    POST /api/chat/conversations/{id}/block/ | unblock/   listing chats only
    POST /api/chat/conversations/{id}/call/       start a voice call {offer}

    GET  /api/chat/calls/incoming/                calls ringing for me
    GET  /api/chat/calls/ice-servers/             STUN / TURN for WebRTC
    GET  /api/chat/calls/{id}/                    state (+ answer for the caller)
    POST /api/chat/calls/{id}/answer/ {answer} | decline/ | end/

Conversations are with HOMLYO support (kind "support") or with the lister
of a property (kind "listing", see models.py). Start a listing chat with
POST /conversations/ {property, message, with_lister: true}.

Access: a member only ever reaches conversations they are part of (as the
member or, for a listing chat, as the lister); anything else is a 404. The support side is a platform administrator
(``User.can_access_admin_panel``); an administrator's *own* conversation is
answered from the member side like anyone else's.
"""

from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, F, Max, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.settings import api_settings
from rest_framework.throttling import ScopedRateThrottle

from accounts.security import log_security_event
from adminpanel.permissions import is_platform_admin
from dashboard.models import Notification
from properties.models import Property
from properties.views import visible_to

from .models import (
    MAX_OPEN_CONVERSATIONS, RING_SECONDS, STALE_CALL_SECONDS, Call, Conversation, Message,
)
from .serializers import (
    CallAnswerSerializer,
    CallOfferSerializer,
    CallSerializer,
    ConversationCreateSerializer,
    ConversationSerializer,
    MessageCreateSerializer,
    MessageSerializer,
)

POLL_PAGE = 100
INITIAL_PAGE = 50


class ChatPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 50


def _unread_for_viewer(user):
    """Unread messages from the other side, for a viewer who is the member
    of some conversations and the lister of others."""
    as_member = Q(user=user, messages__from_staff=True, messages__id__gt=F("user_last_read_id"))
    as_lister = Q(counterpart=user, messages__from_staff=False, messages__id__gt=F("staff_last_read_id"))
    return Count("messages", filter=as_member | as_lister, distinct=True)


def _participating(user):
    return Q(user=user) | Q(kind=Conversation.KIND_LISTING, counterpart=user)


def _is_second_side(conversation, user):
    """True when ``user`` answers ``conversation`` from its second side: the
    lister of a listing chat, or the support team for someone else's
    support chat."""
    if conversation.kind == Conversation.KIND_LISTING:
        return conversation.counterpart_id == user.id
    return conversation.user_id != user.id and is_platform_admin(user)


def _notify(user, title, message):
    Notification.objects.create(user=user, title=title, message=message, notification_type="system")


def _support_team(conversation):
    """Who answers a support conversation: the admin it is assigned to, or
    else every active platform administrator. Never the member themself."""
    assigned = conversation.assigned_to
    if assigned is not None and is_platform_admin(assigned) and assigned.pk != conversation.user_id:
        return [assigned]
    User = get_user_model()
    admins = User.objects.filter(is_active=True, is_verified=True).filter(
        Q(is_superuser=True) | Q(role=User.ROLE_ADMIN))
    return list(admins.exclude(pk=conversation.user_id))


def _notify_support_team(conversation, message):
    """Tell the support team a member is waiting: one notification per
    unread batch (none while earlier member messages are still unread)."""
    earlier_unread = conversation.messages.filter(
        from_staff=False, kind=Message.KIND_TEXT, id__gt=conversation.staff_last_read_id,
    ).exclude(id=message.id).exists()
    if earlier_unread:
        return
    member = (getattr(conversation.user, "name", "") or "").strip() or "A HOMLYO member"
    about = f' about "{conversation.property_title}"' if conversation.property_title else ""
    for admin in _support_team(conversation):
        _notify(admin, f"New support chat message from {member}",
                f"{member} is waiting for a reply{about}. Open Admin → Support chat to answer.")


def _unread_for_staff():
    return Count(
        "messages",
        filter=Q(messages__from_staff=False, messages__id__gt=F("staff_last_read_id")),
        distinct=True,
    )


class ConversationViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    permission_classes = [IsAuthenticated]
    pagination_class = ChatPagination
    serializer_class = ConversationSerializer
    http_method_names = ["get", "post", "head", "options"]

    # ---------------------------------------------------------------- helpers
    def get_throttles(self):
        # Polling would exhaust the global per-user hourly rate, so chat
        # uses its own scoped rates instead (only where throttling is on).
        if ScopedRateThrottle not in api_settings.DEFAULT_THROTTLE_CLASSES:
            return []
        sending = self.request.method == "POST" and self.action in ("create", "messages", "call")
        self.throttle_scope = "chat_send" if sending else "chat_poll"
        return [ScopedRateThrottle()]

    def _is_staff(self):
        return is_platform_admin(self.request.user)

    def _scope_all(self):
        if self.request.query_params.get("scope") != "all":
            return False
        if not self._is_staff():
            raise PermissionDenied("Only the HOMLYO support team can view all conversations.")
        return True

    def _staff_side(self, conversation):
        """True when the requester answers this conversation from its second
        side (support team, or the lister of a listing chat)."""
        return _is_second_side(conversation, self.request.user)

    def _support_view(self, conversation):
        """Staff tooling (member e-mail, assignment) only for support chats."""
        return conversation.kind == Conversation.KIND_SUPPORT and self._staff_side(conversation)

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["staff_view"] = getattr(self, "_staff_view", False)
        return ctx

    def get_queryset(self):
        user = self.request.user
        qs = Conversation.objects.select_related("user", "counterpart", "property", "assigned_to")
        if self.action == "list":
            if self._scope_all():
                self._staff_view = True
                qs = qs.filter(kind=Conversation.KIND_SUPPORT).annotate(unread=_unread_for_staff())
                return self._filter_list(qs, staff=True)
            qs = qs.filter(_participating(user)).annotate(unread=_unread_for_viewer(user))
            kind = self.request.query_params.get("kind")
            if kind in dict(Conversation.KIND_CHOICES):
                qs = qs.filter(kind=kind)
            return self._filter_list(qs, staff=False)
        if self._is_staff():
            # Support sees support chats; listing chats stay private to
            # their two participants.
            return qs.filter(Q(kind=Conversation.KIND_SUPPORT) | _participating(user))
        return qs.filter(_participating(user))

    def _filter_list(self, qs, staff):
        params = self.request.query_params
        state = params.get("status")
        if state in dict(Conversation.STATUS_CHOICES):
            qs = qs.filter(status=state)
        search = " ".join((params.get("q") or "").split())[:100]
        if search:
            in_messages = Message.objects.filter(body__icontains=search).values("conversation_id")
            cond = (Q(subject__icontains=search) | Q(property_title__icontains=search)
                    | Q(id__in=in_messages))
            if staff:
                cond |= Q(user__name__icontains=search) | Q(user__email__icontains=search)
            qs = qs.filter(cond)
        if staff:
            assigned = params.get("assigned")
            if assigned == "me":
                qs = qs.filter(assigned_to=self.request.user)
            elif assigned == "none":
                qs = qs.filter(assigned_to__isnull=True)
            if params.get("unread") == "1":
                qs = qs.filter(unread__gt=0)
        return qs.order_by(F("last_message_at").desc(nulls_last=True), "-id")

    @staticmethod
    def _attach_last_messages(conversations):
        ids = [c.id for c in conversations]
        if not ids:
            return
        last_ids = (Message.objects.filter(conversation_id__in=ids)
                    .values("conversation_id").annotate(last=Max("id")).values_list("last", flat=True))
        by_conv = {m.conversation_id: m for m in Message.objects.filter(id__in=list(last_ids))}
        for conv in conversations:
            conv._last_message = by_conv.get(conv.id)

    def _serialize_one(self, conversation, second_side):
        self._staff_view = second_side and conversation.kind == Conversation.KIND_SUPPORT
        if second_side:
            unread = conversation.messages.filter(
                from_staff=False, id__gt=conversation.staff_last_read_id).count()
        else:
            unread = conversation.messages.filter(
                from_staff=True, id__gt=conversation.user_last_read_id).count()
        conversation.unread = unread
        self._attach_last_messages([conversation])
        return self.get_serializer(conversation).data

    def _notify_listing_message(self, conversation, message, from_lister):
        """One notification per unread batch, to the other participant."""
        if from_lister:
            recipient, unread = conversation.user, Q(from_staff=True, id__gt=conversation.user_last_read_id)
        else:
            recipient, unread = conversation.counterpart, Q(
                from_staff=False, id__gt=conversation.staff_last_read_id)
        if recipient is None or conversation.messages.filter(unread).exclude(id=message.id).exists():
            return
        sender = (getattr(message.sender, "name", "") or "").strip() or "A HOMLYO member"
        about = f' about "{conversation.property_title}"' if conversation.property_title else ""
        _notify(recipient, f"New chat message from {sender}",
                f"{sender} sent you a message{about}. Open Messages to reply.")

    def _notify_member(self, conversation, message):
        """One notification per unread batch of support replies."""
        earlier_unread = conversation.messages.filter(
            from_staff=True, id__gt=conversation.user_last_read_id,
        ).exclude(id=message.id).exists()
        if earlier_unread:
            return
        Notification.objects.create(
            user=conversation.user,
            title="New reply from HOMLYO Support",
            message="You have a new message in Live Chat. Open Messages to read it.",
            notification_type="system",
        )

    # ---------------------------------------------------------------- actions
    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        page = self.paginate_queryset(queryset)
        self._attach_last_messages(page)
        serializer = self.get_serializer(page, many=True)
        return self.get_paginated_response(serializer.data)

    def retrieve(self, request, *args, **kwargs):
        conversation = self.get_object()
        return Response(self._serialize_one(conversation, self._staff_side(conversation)))

    def create(self, request, *args, **kwargs):
        payload = ConversationCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data
        user = request.user
        if data.get("with_lister"):
            return self._create_listing_chat(request, data)

        open_count = Conversation.objects.filter(user=user, status=Conversation.STATUS_OPEN).count()
        if open_count >= MAX_OPEN_CONVERSATIONS:
            raise ValidationError({"detail": (
                f"You already have {MAX_OPEN_CONVERSATIONS} open conversations. "
                "Close one you no longer need, or continue an existing one."
            )})

        prop = data.get("property")
        subject = data.get("subject") or (f"About: {prop.title}"[:120] if prop else "General question")
        with transaction.atomic():
            conversation = Conversation.objects.create(
                user=user, property=prop, property_title=prop.title if prop else "",
                subject=subject,
            )
            message = Message.objects.create(
                conversation=conversation, sender=user, from_staff=False, body=data["message"],
            )
            conversation.last_message_at = message.created_at
            conversation.user_last_read_id = message.id
            conversation.save(update_fields=["last_message_at", "user_last_read_id", "updated_at"])
        log_security_event("chat_conversation_created", request=request, user=user,
                           conversation_id=conversation.id)
        _notify_support_team(conversation, message)
        return Response(self._serialize_one(conversation, False), status=status.HTTP_201_CREATED)

    def _create_listing_chat(self, request, data):
        """Chat with a property's lister. Re-uses the open chat about the
        same listing, so a buyer never ends up with duplicates."""
        user = request.user
        prop = get_object_or_404(visible_to(Property.objects.all(), user), pk=data["property"].pk)
        if prop.owner_id is None:
            raise ValidationError({"property": "This listing can't receive messages."})
        if prop.owner_id == user.id:
            raise ValidationError({"property": "You can't start a chat about your own listing."})

        existing = (Conversation.objects
                    .filter(kind=Conversation.KIND_LISTING, user=user, property=prop)
                    .order_by("-id").first())
        if existing is None:
            open_count = Conversation.objects.filter(user=user, status=Conversation.STATUS_OPEN).count()
            if open_count >= MAX_OPEN_CONVERSATIONS:
                raise ValidationError({"detail": (
                    f"You already have {MAX_OPEN_CONVERSATIONS} open conversations. "
                    "Close one you no longer need, or continue an existing one."
                )})
        elif existing.blocked_by_id:
            raise ValidationError({"detail": "This chat is blocked."})

        with transaction.atomic():
            if existing is None:
                conversation = Conversation.objects.create(
                    kind=Conversation.KIND_LISTING, user=user, counterpart_id=prop.owner_id,
                    property=prop, property_title=prop.title[:200],
                    subject=(data.get("subject") or f"About: {prop.title}")[:120],
                )
                created = True
            else:
                conversation, created = existing, False
                if conversation.status == Conversation.STATUS_CLOSED:
                    conversation.status, conversation.closed_at = Conversation.STATUS_OPEN, None
            message = Message.objects.create(
                conversation=conversation, sender=user, from_staff=False, body=data["message"],
            )
            conversation.last_message_at = message.created_at
            conversation.user_last_read_id = message.id
            conversation.save()
        log_security_event("chat_listing_conversation", request=request, user=user,
                           conversation_id=conversation.id, property_id=prop.id)
        self._notify_listing_message(conversation, message, from_lister=False)
        return Response(self._serialize_one(conversation, False),
                        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=True, methods=["get", "post"], url_path="messages")
    def messages(self, request, pk=None):
        conversation = self.get_object()
        staff = self._staff_side(conversation)
        self._staff_view = staff
        if request.method == "GET":
            qs = conversation.messages.select_related("sender")
            after = request.query_params.get("after")
            if after is not None:
                try:
                    after_id = max(int(after), 0)
                except (TypeError, ValueError):
                    raise ValidationError({"after": "Must be a message id."})
                items = list(qs.filter(id__gt=after_id).order_by("id")[:POLL_PAGE])
                has_more = len(items) == POLL_PAGE
            else:
                items = list(qs.order_by("-id")[:INITIAL_PAGE + 1])
                has_more = len(items) > INITIAL_PAGE
                items = list(reversed(items[:INITIAL_PAGE]))
            return Response({
                "results": MessageSerializer(items, many=True, context=self.get_serializer_context()).data,
                "has_more": has_more,
                "status": conversation.status,
            })

        if conversation.status == Conversation.STATUS_CLOSED:
            raise ValidationError({"detail": "This conversation is closed. Reopen it to send a message."})
        if conversation.blocked_by_id:
            raise ValidationError({"detail": "This chat is blocked. No new messages can be sent."})
        payload = MessageCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        with transaction.atomic():
            message = Message.objects.create(
                conversation=conversation, sender=request.user, from_staff=staff,
                body=payload.validated_data["body"],
            )
            conversation.last_message_at = message.created_at
            fields = ["last_message_at", "updated_at"]
            if staff:
                conversation.staff_last_read_id = message.id
                fields.append("staff_last_read_id")
                if conversation.kind == Conversation.KIND_SUPPORT and conversation.assigned_to_id is None:
                    conversation.assigned_to = request.user
                    fields.append("assigned_to")
            else:
                conversation.user_last_read_id = message.id
                fields.append("user_last_read_id")
            conversation.save(update_fields=fields)
        if conversation.kind == Conversation.KIND_LISTING:
            self._notify_listing_message(conversation, message, from_lister=staff)
        elif staff:
            self._notify_member(conversation, message)
        else:
            _notify_support_team(conversation, message)
        return Response(
            MessageSerializer(message, context=self.get_serializer_context()).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["post"], url_path="read")
    def read(self, request, pk=None):
        conversation = self.get_object()
        latest = conversation.messages.aggregate(last=Max("id"))["last"] or 0
        if self._staff_side(conversation):
            Conversation.objects.filter(pk=conversation.pk, staff_last_read_id__lt=latest).update(
                staff_last_read_id=latest)
        else:
            Conversation.objects.filter(pk=conversation.pk, user_last_read_id__lt=latest).update(
                user_last_read_id=latest)
        return Response({"last_read_id": latest})

    def _set_status(self, request, new_status):
        conversation = self.get_object()
        staff = self._staff_side(conversation)
        if conversation.status != new_status:
            conversation.status = new_status
            conversation.closed_at = timezone.now() if new_status == Conversation.STATUS_CLOSED else None
            conversation.save(update_fields=["status", "closed_at", "updated_at"])
            log_security_event(f"chat_conversation_{new_status}", request=request,
                               user=request.user, conversation_id=conversation.id)
        return Response(self._serialize_one(conversation, staff))

    @action(detail=True, methods=["post"], url_path="close")
    def close(self, request, pk=None):
        return self._set_status(request, Conversation.STATUS_CLOSED)

    @action(detail=True, methods=["post"], url_path="reopen")
    def reopen(self, request, pk=None):
        conversation = self.get_object()
        if (conversation.status == Conversation.STATUS_CLOSED
                and conversation.user_id == request.user.id):
            open_count = Conversation.objects.filter(
                user=request.user, status=Conversation.STATUS_OPEN).count()
            if open_count >= MAX_OPEN_CONVERSATIONS:
                raise ValidationError({"detail": "Close another conversation before reopening this one."})
        return self._set_status(request, Conversation.STATUS_OPEN)

    @action(detail=True, methods=["post"], url_path="assign")
    def assign(self, request, pk=None):
        conversation = self.get_object()
        if not self._support_view(conversation):
            raise PermissionDenied("Only the HOMLYO support team can assign conversations.")
        target = request.data.get("to")
        if target == "me":
            conversation.assigned_to = request.user
        elif target in (None, "", "none"):
            conversation.assigned_to = None
        else:
            raise ValidationError({"to": 'Use "me" or null.'})
        conversation.save(update_fields=["assigned_to", "updated_at"])
        return Response(self._serialize_one(conversation, True))

    @action(detail=False, methods=["get"], url_path="unread")
    def unread(self, request):
        user = request.user
        mine = (Conversation.objects.filter(_participating(user))
                .annotate(unread=_unread_for_viewer(user)).filter(unread__gt=0))
        data = {
            "conversations": mine.count(),
            "messages": sum(mine.values_list("unread", flat=True)),
            "open": Conversation.objects.filter(_participating(user), status=Conversation.STATUS_OPEN).count(),
        }
        if self._is_staff():
            waiting = (Conversation.objects.filter(status=Conversation.STATUS_OPEN)
                       .exclude(user=user).annotate(unread=_unread_for_staff())
                       .filter(unread__gt=0))
            data["support_waiting"] = waiting.count()
            data["support_unassigned"] = Conversation.objects.filter(
                status=Conversation.STATUS_OPEN, assigned_to__isnull=True).exclude(user=user).count()
        return Response(data)

    # ---------------------------------------------------------------- blocking
    def _listing_only(self, conversation):
        if conversation.kind != Conversation.KIND_LISTING:
            raise ValidationError({"detail": "Only chats with a lister can be blocked."})

    @action(detail=True, methods=["post"], url_path="block")
    def block(self, request, pk=None):
        conversation = self.get_object()
        self._listing_only(conversation)
        if conversation.blocked_by_id is None:
            conversation.blocked_by = request.user
            conversation.save(update_fields=["blocked_by", "updated_at"])
            end_live_calls(conversation, reason=Call.STATUS_ENDED)
            log_security_event("chat_conversation_blocked", request=request, user=request.user,
                               conversation_id=conversation.id)
        return Response(self._serialize_one(conversation, self._staff_side(conversation)))

    @action(detail=True, methods=["post"], url_path="unblock")
    def unblock(self, request, pk=None):
        conversation = self.get_object()
        self._listing_only(conversation)
        if conversation.blocked_by_id not in (None, request.user.id):
            raise PermissionDenied("Only the person who blocked this chat can unblock it.")
        if conversation.blocked_by_id is not None:
            conversation.blocked_by = None
            conversation.save(update_fields=["blocked_by", "updated_at"])
        return Response(self._serialize_one(conversation, self._staff_side(conversation)))

    # ---------------------------------------------------------------- voice call
    @action(detail=True, methods=["post"], url_path="call")
    def call(self, request, pk=None):
        conversation = self.get_object()
        if conversation.status == Conversation.STATUS_CLOSED:
            raise ValidationError({"detail": "This conversation is closed. Reopen it to call."})
        if conversation.blocked_by_id:
            raise ValidationError({"detail": "This chat is blocked."})
        payload = CallOfferSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        expire_calls()
        user = request.user
        with transaction.atomic():
            # Lock the conversation row so two people can't start two calls at once.
            list(Conversation.objects.select_for_update().filter(pk=conversation.pk).values_list("pk", flat=True))
            if conversation.calls.filter(status__in=Call.LIVE).exists():
                return Response({"detail": "A call is already in progress in this conversation."},
                                status=status.HTTP_409_CONFLICT)
            if Call.objects.filter(status__in=Call.LIVE).filter(
                    Q(caller=user) | Q(answered_by=user)).exists():
                return Response({"detail": "Finish your current call first."},
                                status=status.HTTP_409_CONFLICT)
            now = timezone.now()
            call = Call.objects.create(
                conversation=conversation, caller=user,
                caller_second_side=self._staff_side(conversation),
                offer=payload.validated_data["offer"], caller_seen_at=now,
            )
        log_security_event("chat_call_started", request=request, user=user,
                           conversation_id=conversation.id, call_id=call.id)
        return Response(CallSerializer(call, context={"request": request}).data,
                        status=status.HTTP_201_CREATED)


# ==================================================================== calls
def _fmt_duration(seconds):
    minutes, secs = divmod(int(seconds), 60)
    if minutes and secs:
        return f"{minutes} min {secs} s"
    return f"{minutes} min" if minutes else f"{secs} s"


def _call_log_text(call):
    if call.status == Call.STATUS_ENDED and call.answered_at:
        return f"Voice call · {_fmt_duration(call.duration_seconds)}"
    if call.status == Call.STATUS_DECLINED:
        return "Declined voice call"
    return "Missed voice call"


def _finish(call, new_status):
    """Close a live call and write its line into the chat (once)."""
    if call.status not in Call.LIVE:
        return call
    if call.status == Call.STATUS_RINGING and new_status == Call.STATUS_ENDED:
        new_status = Call.STATUS_CANCELLED
    call.status = new_status
    call.ended_at = timezone.now()
    call.save(update_fields=["status", "ended_at"])
    conversation = call.conversation
    message = Message.objects.create(
        conversation=conversation, sender=call.caller, from_staff=call.caller_second_side,
        kind=Message.KIND_CALL, body=_call_log_text(call),
    )
    Conversation.objects.filter(pk=conversation.pk).update(last_message_at=message.created_at)
    if call.status in (Call.STATUS_MISSED, Call.STATUS_CANCELLED):
        recipients = _callees(call)
        if (not recipients and conversation.kind == Conversation.KIND_SUPPORT
                and not call.caller_second_side):
            # A member's call to support rang the whole team; tell them.
            recipients = _support_team(conversation)
        for recipient in recipients:
            _notify(recipient, "Missed voice call",
                    f"You missed a voice call from {_caller_name(call)}. Open Messages to call back.")
    return call


def end_live_calls(conversation, reason):
    for call in conversation.calls.filter(status__in=Call.LIVE).select_related("conversation", "caller"):
        _finish(call, reason)


def expire_calls():
    """Unanswered calls become missed; a call whose other side stopped
    checking in (tab closed, connection lost) ends. Cheap: few live rows."""
    now = timezone.now()
    ring_cutoff = now - timedelta(seconds=RING_SECONDS)
    stale_cutoff = now - timedelta(seconds=STALE_CALL_SECONDS)
    live = Call.objects.filter(status__in=Call.LIVE).select_related("conversation", "caller")
    for call in live.filter(status=Call.STATUS_RINGING, created_at__lt=ring_cutoff):
        _finish(call, Call.STATUS_MISSED)
    for call in live.filter(status=Call.STATUS_ACTIVE).filter(
            Q(caller_seen_at__lt=stale_cutoff) | Q(callee_seen_at__lt=stale_cutoff)):
        _finish(call, Call.STATUS_ENDED)


def _caller_name(call):
    conversation = call.conversation
    if conversation.kind == Conversation.KIND_SUPPORT and call.caller_second_side:
        return "HOMLYO Support"
    return (getattr(call.caller, "name", "") or "").strip() or "A HOMLYO member"


def _callees(call):
    """Who the call rings for. Support calls from a member ring for the whole
    support team until someone answers."""
    conversation = call.conversation
    if call.answered_by_id:
        return [call.answered_by]
    if call.caller_second_side:
        return [conversation.user]
    if conversation.kind == Conversation.KIND_LISTING:
        return [conversation.counterpart] if conversation.counterpart_id else []
    return []  # support team: shown in the support inbox, no per-person notification


def _is_callee(call, user):
    conversation = call.conversation
    if call.answered_by_id:
        return call.answered_by_id == user.id
    if call.caller_second_side:
        return conversation.user_id == user.id
    if conversation.kind == Conversation.KIND_LISTING:
        return conversation.counterpart_id == user.id
    return conversation.user_id != user.id and is_platform_admin(user)


def _incoming_q(user):
    q = (Q(caller_second_side=True, conversation__user=user)
         | Q(caller_second_side=False, conversation__kind=Conversation.KIND_LISTING,
             conversation__counterpart=user))
    if is_platform_admin(user):
        q |= (Q(caller_second_side=False, conversation__kind=Conversation.KIND_SUPPORT)
              & ~Q(conversation__user=user))
    return q


class CallViewSet(viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated]
    serializer_class = CallSerializer
    queryset = Call.objects.select_related("conversation", "caller", "answered_by")

    def get_throttles(self):
        if ScopedRateThrottle not in api_settings.DEFAULT_THROTTLE_CLASSES:
            return []
        self.throttle_scope = "chat_poll"
        return [ScopedRateThrottle()]

    def _get_call(self, pk):
        call = get_object_or_404(self.get_queryset(), pk=pk)
        user = self.request.user
        if call.caller_id != user.id and not _is_callee(call, user):
            raise Http404Like()
        return call

    def _data(self, call):
        return CallSerializer(call, context={"request": self.request}).data

    def retrieve(self, request, pk=None):
        expire_calls()
        call = self._get_call(pk)
        if call.status in Call.LIVE:
            field = "caller_seen_at" if call.caller_id == request.user.id else "callee_seen_at"
            setattr(call, field, timezone.now())
            call.save(update_fields=[field])
        return Response(self._data(call))

    @action(detail=False, methods=["get"], url_path="incoming")
    def incoming(self, request):
        expire_calls()
        calls = (self.get_queryset().filter(status=Call.STATUS_RINGING)
                 .filter(_incoming_q(request.user)).exclude(caller=request.user).order_by("created_at")[:5])
        return Response({"results": [self._data(c) for c in calls]})

    @action(detail=False, methods=["get"], url_path="ice-servers")
    def ice_servers(self, request):
        return Response({"ice_servers": settings.WEBRTC_ICE_SERVERS})

    @action(detail=True, methods=["post"], url_path="answer")
    def answer(self, request, pk=None):
        payload = CallAnswerSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        expire_calls()
        with transaction.atomic():
            call = self._get_call(pk)
            # of=("self",): PostgreSQL can't lock the nullable side of the
            # outer joins select_related adds, so lock only the call row.
            call = Call.objects.select_for_update(of=("self",)).select_related(
                "conversation", "caller", "answered_by").get(pk=call.pk)
            if not _is_callee(call, request.user):
                raise PermissionDenied("Only the person being called can answer.")
            if call.status != Call.STATUS_RINGING:
                return Response({"detail": "This call has already been answered or has ended."},
                                status=status.HTTP_409_CONFLICT)
            now = timezone.now()
            call.status, call.answer = Call.STATUS_ACTIVE, payload.validated_data["answer"]
            call.answered_by, call.answered_at, call.callee_seen_at = request.user, now, now
            call.save(update_fields=["status", "answer", "answered_by", "answered_at", "callee_seen_at"])
        return Response(self._data(call))

    @action(detail=True, methods=["post"], url_path="decline")
    def decline(self, request, pk=None):
        call = self._get_call(pk)
        if not _is_callee(call, request.user):
            raise PermissionDenied("Only the person being called can decline.")
        if call.status == Call.STATUS_RINGING and call.conversation.kind == Conversation.KIND_SUPPORT \
                and not call.caller_second_side:
            # One agent declining doesn't stop the call ringing for the rest of the team.
            return Response(self._data(call))
        if call.status == Call.STATUS_RINGING:
            _finish(call, Call.STATUS_DECLINED)
        return Response(self._data(call))

    @action(detail=True, methods=["post"], url_path="end")
    def end(self, request, pk=None):
        call = self._get_call(pk)
        _finish(call, Call.STATUS_ENDED)
        return Response(self._data(call))


class Http404Like(PermissionDenied):
    """A call you're not part of looks exactly like one that doesn't exist."""
    status_code = 404
    default_detail = "Not found."
    default_code = "not_found"
