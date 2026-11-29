"""
Security visits / inspections for active Property Protection orders.

Security team (admin or security_executive - accounts.permissions.IsAssessmentManager):

    GET   /api/security/staff/orders/                    active, paid orders to visit
    GET   /api/security/staff/visits/?status=            every visit
    POST  /api/security/orders/<order_id>/visits/        schedule a visit
    PATCH /api/security/visits/<id>/                     reschedule / complete (+report) / cancel
    POST  /api/security/visits/<id>/photos/              upload an inspection photo

Owner and security team:

    GET   /api/security/visits/                          (owner: own visits - existing endpoint)
    GET   /api/security/visit-photos/<id>/download/      private photo stream

Photos are private (they show the inside of a home): stored under
``visit_photos/`` with random names, never served from /media/.
"""

import logging

from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from zoneinfo import ZoneInfo

from django.utils import timezone

from properties.india import PROPERTY_TIME_ZONE
from rest_framework import generics, serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAssessmentManager
from accounts.security import log_security_event
from emails import events as email_events

from .models import SecurityOrder, SecurityVisit, SecurityVisitPhoto

logger = logging.getLogger("homlyo")

MAX_PHOTOS_PER_VISIT = 20


# ----------------------------------------------------------------------
# serializers
# ----------------------------------------------------------------------

class VisitPhotoSerializer(serializers.ModelSerializer):
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = SecurityVisitPhoto
        fields = ["id", "caption", "download_url", "created_at"]
        read_only_fields = fields

    def get_download_url(self, obj):
        request = self.context.get("request")
        path = f"/api/security/visit-photos/{obj.id}/download/"
        return request.build_absolute_uri(path) if request else path


class VisitSerializer(serializers.ModelSerializer):
    """Read model shared by owners and the security team."""

    order_id = serializers.CharField(source="security_order.order_id", read_only=True)
    property_id = serializers.IntegerField(source="security_order.property_id", read_only=True)
    plan_name = serializers.CharField(source="security_order.plan.name", read_only=True)
    property = serializers.SerializerMethodField()
    photos = VisitPhotoSerializer(many=True, read_only=True)
    # visit_date/start_time/end_time are wall-clock times at the property.
    # Every property is in India, so they are IST; the zone is stated
    # explicitly so international viewers can be shown their local time.
    time_zone = serializers.SerializerMethodField()

    class Meta:
        model = SecurityVisit
        fields = [
            "id", "security_order", "order_id", "property_id", "property", "plan_name",
            "visit_date", "start_time", "end_time", "time_zone",
            "executive_name", "executive_phone",
            "status", "notes", "report", "completed_at", "photos", "created_at",
        ]
        read_only_fields = fields

    def get_time_zone(self, obj):
        return PROPERTY_TIME_ZONE

    def get_property(self, obj):
        # One query for every visit being serialized (was one per visit).
        pmap = self.context.get("_visit_properties")
        if pmap is None or obj.security_order.property_id not in pmap:
            from properties.models import Property

            parent_rows = getattr(self.parent, "instance", None)
            rows = list(parent_rows) if parent_rows is not None else [obj]
            ids = {r.security_order.property_id for r in rows} | {obj.security_order.property_id}
            pmap = {
                p.id: p for p in Property.objects.filter(id__in=ids).only(
                    "id", "title", "city", "state")
            }
            for missing in ids - pmap.keys():
                pmap[missing] = None
            self.context["_visit_properties"] = pmap
        p = pmap.get(obj.security_order.property_id)
        return {"id": p.id, "title": p.title, "city": p.city, "state": p.state} if p else None


class VisitScheduleSerializer(serializers.Serializer):
    visit_date = serializers.DateField()
    start_time = serializers.TimeField()
    end_time = serializers.TimeField()
    executive_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    executive_phone = serializers.RegexField(r"^\+?[0-9 ]{7,20}$", required=False, allow_blank=True)
    notes = serializers.CharField(max_length=2000, required=False, allow_blank=True)

    def validate(self, attrs):
        order = self.context["order"]
        if attrs["end_time"] <= attrs["start_time"]:
            raise serializers.ValidationError({"end_time": "End time must be after the start time."})
        # "Today" at the property (IST), not on the server clock (UTC).
        if attrs["visit_date"] < timezone.localdate(timezone=ZoneInfo(PROPERTY_TIME_ZONE)):
            raise serializers.ValidationError({"visit_date": "A visit cannot be scheduled in the past."})
        if order.start_date and attrs["visit_date"] < order.start_date:
            raise serializers.ValidationError({"visit_date": "The visit must be within the coverage period."})
        if order.end_date and attrs["visit_date"] > order.end_date:
            raise serializers.ValidationError({"visit_date": "The visit must be within the coverage period."})
        return attrs


class VisitUpdateSerializer(serializers.Serializer):
    ACTIONS = ("reschedule", "complete", "cancel", "note")

    action = serializers.ChoiceField(choices=ACTIONS)
    visit_date = serializers.DateField(required=False)
    start_time = serializers.TimeField(required=False)
    end_time = serializers.TimeField(required=False)
    report = serializers.CharField(max_length=5000, required=False, allow_blank=True)
    notes = serializers.CharField(max_length=2000, required=False, allow_blank=True)

    def validate(self, attrs):
        visit = self.context["visit"]
        action = attrs["action"]
        if action != "note" and visit.status != "scheduled":
            raise serializers.ValidationError(
                f"Only a scheduled visit can be {action}d; this visit is {visit.status}."
            )
        if action == "reschedule":
            for field in ("visit_date", "start_time", "end_time"):
                if not attrs.get(field):
                    raise serializers.ValidationError({field: "Required to reschedule."})
            VisitScheduleSerializer(
                data={k: str(attrs[k]) for k in ("visit_date", "start_time", "end_time")},
                context={"order": visit.security_order},
            ).is_valid(raise_exception=True)
        if action == "complete":
            if not (attrs.get("report") or "").strip():
                raise serializers.ValidationError({"report": "Write the inspection report to complete the visit."})
            if visit.visit_date > timezone.localdate():
                raise serializers.ValidationError("A future visit cannot be completed yet.")
        return attrs


class VisitPhotoUploadSerializer(serializers.Serializer):
    image = serializers.ImageField()
    caption = serializers.CharField(max_length=200, required=False, allow_blank=True)

    def validate_image(self, value):
        from properties.serializers import validate_uploaded_image

        return validate_uploaded_image(value)


# ----------------------------------------------------------------------
# helpers
# ----------------------------------------------------------------------

def _notify_owner(visit, title, message):
    owner = visit.security_order.user
    try:
        from dashboard.models import Notification

        Notification.objects.create(user=owner, title=title, message=message,
                                    notification_type="inspection")
    except Exception:  # pragma: no cover
        logger.exception("visit notification failed")
    email_events.send_visit_update(visit, title=title, message=message)


def _can_view_visit(user, visit):
    return bool(
        user and user.is_authenticated
        and (visit.security_order.user_id == user.id or getattr(user, "can_manage_assessments", False))
    )


# ----------------------------------------------------------------------
# views - security team
# ----------------------------------------------------------------------

class StaffActiveOrdersView(APIView):
    """Active, paid protection orders (the ones that can receive visits)."""

    permission_classes = [IsAssessmentManager]

    def get(self, request):
        from properties.models import Property

        today = timezone.localdate()
        orders = list(
            SecurityOrder.objects.filter(status="active", payment_status="paid")
            .exclude(end_date__lt=today)
            .select_related("plan", "user").order_by("end_date")
        )
        props = {p.id: p for p in Property.objects.filter(id__in=[o.property_id for o in orders])}
        upcoming = set(
            SecurityVisit.objects.filter(security_order__in=orders, status="scheduled")
            .values_list("security_order_id", flat=True)
        )
        return Response([
            {
                "order_id": o.order_id,
                "plan_name": o.plan.name,
                "owner_name": o.user.name or o.user.email,
                "property": (
                    {"id": props[o.property_id].id, "title": props[o.property_id].title,
                     "city": props[o.property_id].city, "location": props[o.property_id].location}
                    if o.property_id in props else None
                ),
                "start_date": o.start_date,
                "end_date": o.end_date,
                "has_scheduled_visit": o.id in upcoming,
            }
            for o in orders
        ])


class StaffVisitListView(generics.ListAPIView):
    permission_classes = [IsAssessmentManager]
    serializer_class = VisitSerializer

    def get_queryset(self):
        qs = SecurityVisit.objects.select_related(
            "security_order", "security_order__plan").prefetch_related("photos")
        status_param = self.request.query_params.get("status")
        if status_param in dict(SecurityVisit.VISIT_STATUS):
            qs = qs.filter(status=status_param)
        return qs.order_by("visit_date", "start_time")


class VisitScheduleView(APIView):
    permission_classes = [IsAssessmentManager]

    def post(self, request, order_id):
        order = get_object_or_404(SecurityOrder.objects.select_related("plan", "user"),
                                  order_id=order_id)
        if order.status != "active" or order.payment_status != "paid":
            return Response({"detail": "Visits can only be scheduled for an active, paid order."},
                            status=status.HTTP_400_BAD_REQUEST)
        serializer = VisitScheduleSerializer(data=request.data, context={"order": order})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        visit = SecurityVisit.objects.create(
            security_order=order,
            visit_date=data["visit_date"],
            start_time=data["start_time"],
            end_time=data["end_time"],
            executive=request.user,
            executive_name=(data.get("executive_name") or request.user.name or request.user.email)[:150],
            executive_phone=data.get("executive_phone", ""),
            notes=data.get("notes", ""),
        )
        log_security_event("security_visit_scheduled", request=request, user=request.user,
                           order_id=order.order_id, visit_id=visit.id)
        _notify_owner(visit, "Security visit scheduled",
                      f"A security visit is scheduled on {visit.visit_date} "
                      f"between {visit.start_time:%H:%M} and {visit.end_time:%H:%M}.")
        return Response(VisitSerializer(visit, context={"request": request}).data,
                        status=status.HTTP_201_CREATED)


class VisitUpdateView(APIView):
    permission_classes = [IsAssessmentManager]

    def patch(self, request, id):
        visit = get_object_or_404(SecurityVisit.objects.select_related("security_order__user"), id=id)
        serializer = VisitUpdateSerializer(data=request.data, context={"visit": visit})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        action = data["action"]

        if data.get("notes") is not None:
            visit.notes = data["notes"]
        if action == "reschedule":
            visit.visit_date, visit.start_time, visit.end_time = (
                data["visit_date"], data["start_time"], data["end_time"])
            title = "Security visit rescheduled"
            message = (f"Your security visit was moved to {visit.visit_date} "
                       f"{visit.start_time:%H:%M}-{visit.end_time:%H:%M}.")
        elif action == "complete":
            visit.status = "completed"
            visit.report = data["report"].strip()
            visit.completed_at = timezone.now()
            title = "Security visit completed"
            message = "The security visit is complete. The inspection report is available in HOMLYO."
        elif action == "cancel":
            visit.status = "cancelled"
            title = "Security visit cancelled"
            message = f"The security visit planned for {visit.visit_date} was cancelled."
        else:
            title = message = None
        visit.save()

        log_security_event("security_visit_update", request=request, user=request.user,
                           visit_id=visit.id, action=action)
        if title:
            _notify_owner(visit, title, message)
        return Response(VisitSerializer(visit, context={"request": request}).data)


class VisitPhotoUploadView(APIView):
    permission_classes = [IsAssessmentManager]

    def post(self, request, id):
        visit = get_object_or_404(SecurityVisit, id=id)
        if visit.status == "cancelled":
            return Response({"detail": "Cannot add photos to a cancelled visit."},
                            status=status.HTTP_400_BAD_REQUEST)
        if visit.photos.count() >= MAX_PHOTOS_PER_VISIT:
            return Response({"detail": f"A visit can have at most {MAX_PHOTOS_PER_VISIT} photos."},
                            status=status.HTTP_400_BAD_REQUEST)
        serializer = VisitPhotoUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        photo = SecurityVisitPhoto.objects.create(
            visit=visit, image=serializer.validated_data["image"],
            caption=serializer.validated_data.get("caption", ""), uploaded_by=request.user,
        )
        log_security_event("security_visit_photo_upload", request=request, user=request.user,
                           visit_id=visit.id, photo_id=photo.id)
        return Response(VisitPhotoSerializer(photo, context={"request": request}).data,
                        status=status.HTTP_201_CREATED)


# ----------------------------------------------------------------------
# views - owner + team
# ----------------------------------------------------------------------

class VisitPhotoDownloadView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, id):
        photo = get_object_or_404(
            SecurityVisitPhoto.objects.select_related("visit__security_order"), id=id)
        if not _can_view_visit(request.user, photo.visit):
            raise Http404  # do not reveal that it exists
        try:
            handle = photo.image.open("rb")
        except FileNotFoundError:
            raise Http404
        response = FileResponse(handle, filename=photo.image.name.rsplit("/", 1)[-1])
        response["Cache-Control"] = "private, no-store"
        return response
