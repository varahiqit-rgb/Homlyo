"""Live Chat API (REST + short polling).

    GET  /api/chat/conversations/                 own conversations (staff: ?scope=all)
    POST /api/chat/conversations/                 start one {subject?, property?, message}
    GET  /api/chat/conversations/{id}/
    GET  /api/chat/conversations/{id}/messages/?after=<id>
    POST /api/chat/conversations/{id}/messages/   {body}
    POST /api/chat/conversations/{id}/read/
    POST /api/chat/conversations/{id}/close/ | reopen/
    POST /api/chat/conversations/{id}/assign/     staff only {to: "me" | null}
    GET  /api/chat/conversations/unread/          badge counts

Access: a member only ever reaches their own conversations (anything else
is a 404). The support side is a platform administrator
(``User.can_access_admin_panel``); an administrator's *own* conversation is
answered from the member side like anyone else's.
"""

from django.db import transaction
from django.db.models import Count, F, Max, Q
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

from .models import MAX_OPEN_CONVERSATIONS, Conversation, Message
from .serializers import (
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


def _unread_for_member():
    return Count(
        "messages",
        filter=Q(messages__from_staff=True, messages__id__gt=F("user_last_read_id")),
        distinct=True,
    )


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
        sending = self.request.method == "POST" and self.action in ("create", "messages")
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
        """True when the caller answers this conversation as support."""
        return conversation.user_id != self.request.user.id and self._is_staff()

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["staff_view"] = getattr(self, "_staff_view", False)
        return ctx

    def get_queryset(self):
        user = self.request.user
        qs = Conversation.objects.select_related("user", "property", "assigned_to")
        if self.action == "list":
            if self._scope_all():
                self._staff_view = True
                qs = qs.annotate(unread=_unread_for_staff())
                return self._filter_list(qs, staff=True)
            qs = qs.filter(user=user).annotate(unread=_unread_for_member())
            return self._filter_list(qs, staff=False)
        if self._is_staff():
            return qs
        return qs.filter(user=user)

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

    def _serialize_one(self, conversation, staff_view):
        self._staff_view = staff_view
        if staff_view:
            unread = conversation.messages.filter(
                from_staff=False, id__gt=conversation.staff_last_read_id).count()
        else:
            unread = conversation.messages.filter(
                from_staff=True, id__gt=conversation.user_last_read_id).count()
        conversation.unread = unread
        self._attach_last_messages([conversation])
        return self.get_serializer(conversation).data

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
        return Response(self._serialize_one(conversation, False), status=status.HTTP_201_CREATED)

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
                if conversation.assigned_to_id is None:
                    conversation.assigned_to = request.user
                    fields.append("assigned_to")
            else:
                conversation.user_last_read_id = message.id
                fields.append("user_last_read_id")
            conversation.save(update_fields=fields)
        if staff:
            self._notify_member(conversation, message)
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
                and not self._staff_side(conversation)):
            open_count = Conversation.objects.filter(
                user=request.user, status=Conversation.STATUS_OPEN).count()
            if open_count >= MAX_OPEN_CONVERSATIONS:
                raise ValidationError({"detail": "Close another conversation before reopening this one."})
        return self._set_status(request, Conversation.STATUS_OPEN)

    @action(detail=True, methods=["post"], url_path="assign")
    def assign(self, request, pk=None):
        conversation = self.get_object()
        if not self._staff_side(conversation):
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
        mine = (Conversation.objects.filter(user=user).annotate(unread=_unread_for_member())
                .filter(unread__gt=0))
        data = {
            "conversations": mine.count(),
            "messages": sum(mine.values_list("unread", flat=True)),
            "open": Conversation.objects.filter(user=user, status=Conversation.STATUS_OPEN).count(),
        }
        if self._is_staff():
            waiting = (Conversation.objects.filter(status=Conversation.STATUS_OPEN)
                       .exclude(user=user).annotate(unread=_unread_for_staff())
                       .filter(unread__gt=0))
            data["support_waiting"] = waiting.count()
            data["support_unassigned"] = Conversation.objects.filter(
                status=Conversation.STATUS_OPEN, assigned_to__isnull=True).exclude(user=user).count()
        return Response(data)
