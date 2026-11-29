import logging

from django.core.cache import cache
from django.db.models import Count, Min, Q
from django.db.models.functions import Lower
from django.http import FileResponse, Http404
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.permissions import AllowAny, IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.response import Response
from rest_framework.settings import api_settings
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import IsOwnerOrAdmin, IsVerificationReviewer
from accounts.security import log_security_event
from emails import events as email_events

from .currency import get_rates
from .india import STATES_AND_UTS, normalize_state
from .models import Property, PropertyDocument
from .serializers import (
    PropertyContactSerializer,
    PropertyDocumentSerializer,
    PropertyListSerializer,
    PropertyPreviewSerializer,
    PropertySerializer,
    PropertyVerifySerializer,
)
from .services import PropertyPostingEntitlementService

logger = logging.getLogger("homlyo")


def _is_reviewer(user):
    return bool(getattr(user, "can_review_verification", False))


def _may_manage_verification(user, obj):
    """Owner of the listing, or a member of the legal review team."""
    return bool(
        user and user.is_authenticated and (obj.owner_id == user.id or _is_reviewer(user))
    )


# Allowed verification decisions per current ``verification_status``.
# "reject" from "approved" revokes a previously granted badge.
VERIFICATION_TRANSITIONS = {
    "start_review": {"pending"},
    "documents_received": {"pending", "in_review"},
    "request_correction": {"pending", "in_review"},
    "approve": {"pending", "in_review"},
    "reject": {"pending", "in_review", "approved"},
}

MAX_DOCUMENTS_PER_PROPERTY = 20

# Public, anonymous Home Page preview + location facets are identical for
# every visitor, so they are cached briefly and invalidated on any listing
# change (see properties.signals).
PREVIEW_CACHE_KEY = "properties:preview:v2"
LOCATIONS_CACHE_KEY = "properties:locations:v1"
PUBLIC_CACHE_SECONDS = 120

ORDERINGS = {
    "newest": ("-created_at",),
    "oldest": ("created_at",),
    "price_asc": ("price", "-created_at"),
    "price_desc": ("-price", "-created_at"),
}


# ============================================================
# PROPERTIES MODULE  (listing + discovery)
# ============================================================

class PropertyViewSet(viewsets.ModelViewSet):
    """
    Property Marketplace: a property becomes publicly listed immediately on
    successful submission. Property Verification (legal/document review) is
    a fully separate, optional service and never gates marketplace
    visibility - see ``is_verified`` / ``verification_status`` on the model,
    which are purely informational "Legally Verified" / "Verification
    Pending" badges here, not an access gate.

    Access rules
    ------------
    list / retrieve : anyone -> all listed properties (any verification state)
    create          : any authenticated user within their posting entitlement
                      (see ``properties.services.PropertyPostingEntitlementService``)
    update / delete : listing owner or admin only  (object-level check)
    verify / review : admin / legal expert only (IsVerificationReviewer)
    """

    owner_field = "owner"

    def get_permissions(self):
        if self.action in ("update", "partial_update", "destroy"):
            return [IsAuthenticatedOrReadOnly(), IsOwnerOrAdmin()]
        if self.action in ("verify", "review_document"):
            return [IsVerificationReviewer()]
        if self.action in ("documents", "verification", "submit", "contact"):
            return [IsAuthenticated()]
        if self.action in ("preview", "locations", "exchange_rates"):
            return [AllowAny()]
        return [IsAuthenticatedOrReadOnly()]

    def get_throttles(self):
        # Respects the test-suite's throttle relaxation (settings sets
        # DEFAULT_THROTTLE_CLASSES = [] while RUNNING_TESTS) since it reads
        # the same live setting rather than hardcoding the throttle class.
        if self.action == "create" and ScopedRateThrottle in api_settings.DEFAULT_THROTTLE_CLASSES:
            self.throttle_scope = "create_property"
            return [ScopedRateThrottle()]
        if self.action == "contact" and ScopedRateThrottle in api_settings.DEFAULT_THROTTLE_CLASSES:
            self.throttle_scope = "property_contact"
            return [ScopedRateThrottle()]
        return super().get_throttles()

    def get_serializer_class(self):
        if self.action == "list":
            return PropertyListSerializer
        return PropertySerializer

    # -- queryset + public visibility + discovery filters ----------------
    def get_queryset(self):
        qs = Property.objects.select_related("owner")
        # Only the full serializer reads documents (timeline, summary, list);
        # the list serializer never does, so don't prefetch them there.
        if self.action != "list":
            qs = qs.prefetch_related("documents")
        user = self.request.user
        params = self.request.query_params

        # Property Marketplace: every listed property is publicly visible
        # regardless of legal-verification state. "mine=1" still narrows to
        # the caller's own listings (any state); admins keep "all=1" as a
        # no-op alias since the base queryset is already everything.
        if user.is_authenticated and params.get("mine") == "1":
            base = qs.filter(owner=user)
        else:
            base = qs

        if self.action == "list" and params.get("queue") == "verification":
            return self._verification_queue(base, params)

        return self._apply_discovery_filters(base, params)

    def _verification_queue(self, qs, params):
        """Legal team review queue: everything awaiting a decision (or an
        owner correction), Verification-membership holders first (their
        priority benefit), then oldest first. Reviewers only."""
        from django.db.models import Case, IntegerField, Value, When

        from memberships.services import priority_subquery

        if not _is_reviewer(self.request.user):
            raise PermissionDenied("The verification queue is for the legal team.")
        qs = qs.filter(verification_status__in=["pending", "in_review", "rejected"])
        qs = self._apply_discovery_filters(qs, {k: v for k, v in params.items()
                                                if k != "verification_status"})
        return qs.annotate(
            priority_review=priority_subquery("owner", service="verification"),
            stage=Case(
                When(verification_status="in_review", then=Value(0)),
                When(verification_status="pending", then=Value(1)),
                default=Value(2), output_field=IntegerField(),
            ),
        ).order_by("-priority_review", "stage", "created_at")

    @staticmethod
    def _apply_discovery_filters(qs, params):
        """Server-side search / filter for the Properties discovery view.

        Filtering here (not on the client) keeps the visibility guarantees
        above intact - the client can only narrow what it is already
        allowed to see.
        """
        purpose = params.get("purpose")
        if purpose in {"sale", "rent", "use"}:
            qs = qs.filter(purpose=purpose)

        ptype = params.get("property_type")
        if ptype:
            qs = qs.filter(property_type=ptype)

        vstatus = params.get("verification_status")
        if vstatus in {"pending", "in_review", "approved", "rejected"}:
            qs = qs.filter(verification_status=vstatus)

        # -- Indian geography ------------------------------------------
        state = (params.get("state") or "").strip()
        if state:
            qs = qs.filter(state=normalize_state(state) or state)

        city = (params.get("city") or "").strip()
        if city:
            qs = qs.filter(city__iexact=city)

        locality = (params.get("locality") or "").strip()
        if locality:
            qs = qs.filter(Q(locality__icontains=locality) | Q(location__icontains=locality))

        pincode = "".join(ch for ch in (params.get("pincode") or "") if ch.isdigit())
        if pincode:
            # A full PIN matches exactly; 3-5 digits match the postal
            # region/district prefix (e.g. "560" = Bengaluru).
            if len(pincode) == 6:
                qs = qs.filter(pincode=pincode)
            elif 3 <= len(pincode) < 6:
                qs = qs.filter(pincode__startswith=pincode)

        location = (params.get("location") or "").strip()
        if location:
            qs = qs.filter(
                Q(city__icontains=location)
                | Q(state__icontains=location)
                | Q(locality__icontains=location)
                | Q(location__icontains=location)
                | Q(pincode=location)
            )

        search = (params.get("q") or params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(title__icontains=search)
                | Q(description__icontains=search)
                | Q(city__icontains=search)
                | Q(locality__icontains=search)
            )

        min_beds = params.get("min_bedrooms")
        if min_beds and min_beds.isdigit():
            qs = qs.filter(bedrooms__gte=int(min_beds))

        ordering = ORDERINGS.get(params.get("ordering") or "")
        if ordering:
            qs = qs.order_by(*ordering)

        for field, param in (("price__gte", "min_price"), ("price__lte", "max_price")):
            raw = params.get(param)
            if raw:
                try:
                    qs = qs.filter(**{field: float(raw)})
                except (TypeError, ValueError):
                    pass
        return qs

    def _protected_ids(self, ids):
        """One query to know which of these properties are actively
        protected for the caller, so the "Protection Active" badge never
        lies and there is no per-row query."""
        user = self.request.user
        if not user.is_authenticated or not ids:
            return set()
        try:
            from security.selectors import protected_property_ids

            return protected_property_ids(user, ids)
        except Exception:  # pragma: no cover - badge is best-effort
            return set()

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        if self.action == "retrieve":
            ctx["protected_ids"] = self._protected_ids([int(self.kwargs["pk"])])
        return ctx

    def list(self, request, *args, **kwargs):
        # The protection badge is computed for exactly the rows on this page
        # (it used to re-run the filtered query for up to 200 ids, so rows
        # beyond the 200th never got their badge).
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        rows = list(page if page is not None else queryset)
        context = self.get_serializer_context()
        context["protected_ids"] = self._protected_ids([p.id for p in rows])
        data = self.get_serializer_class()(rows, many=True, context=context).data
        return self.get_paginated_response(data) if page is not None else Response(data)

    # -- Home Page marketplace previews (public, unauthenticated) --------
    @action(detail=False, methods=["get"], url_path="preview", permission_classes=[AllowAny])
    def preview(self, request):
        """A handful of real, recent listings for the public Home Page.

        Deliberately uses its own minimal serializer (no owner identity, no
        contact info, no verification/document internals) rather than the
        list serializer - the Home Page is unauthenticated and must never
        leak anything beyond what a "browse" card needs.
        """
        anonymous = not request.user.is_authenticated
        if anonymous:
            cached = cache.get(PREVIEW_CACHE_KEY)
            if cached is not None:
                return Response(cached)

        rows = list(Property.objects.order_by("-created_at")[:6])
        protected_ids = self._protected_ids([p.id for p in rows])
        data = PropertyPreviewSerializer(
            rows, many=True, context={"request": request, "protected_ids": protected_ids}
        ).data
        if anonymous:
            cache.set(PREVIEW_CACHE_KEY, data, PUBLIC_CACHE_SECONDS)
        return Response(data)

    # -- marketplace location facets (public) --------------------------
    @action(detail=False, methods=["get"], url_path="locations", permission_classes=[AllowAny])
    def locations(self, request):
        """Indian states/UTs (all of them, for the filter) with listing
        counts, plus the cities that actually have listings per state."""
        data = cache.get(LOCATIONS_CACHE_KEY)
        if data is None:
            counts = {
                row["state"]: row["n"]
                for row in Property.objects.values("state").annotate(n=Count("id"))
            }
            cities = {}
            city_rows = (
                Property.objects.annotate(city_key=Lower("city"))
                .values("state", "city_key")
                .annotate(n=Count("id"), name=Min("city"))
                .order_by("state", "city_key")
            )
            for row in city_rows:
                cities.setdefault(row["state"], []).append(
                    {"name": row["name"].strip().title(), "count": row["n"]}
                )
            data = {
                "country": "IN",
                "states": [
                    {"code": code, "name": name, "count": counts.get(name, 0),
                     "cities": cities.get(name, [])}
                    for code, name in STATES_AND_UTS
                ],
            }
            cache.set(LOCATIONS_CACHE_KEY, data, PUBLIC_CACHE_SECONDS)
        return Response(data)

    @action(detail=False, methods=["get"], url_path="exchange-rates",
            permission_classes=[AllowAny])
    def exchange_rates(self, request):
        """Indicative INR -> other currency rates for display only."""
        response = Response(get_rates())
        response["Cache-Control"] = "public, max-age=3600"
        return response

    # -- create --------------------------------------------------------
    def create(self, request, *args, **kwargs):
        # Property Marketplace posting limit: 5 free listings, then an
        # active membership covering the marketplace service is required.
        # Enforced here, server-side, before any validation/serializer work -
        # this cannot be bypassed by calling the API directly.
        if not getattr(request.user, "is_privileged", False):
            result = PropertyPostingEntitlementService.evaluate(request.user)
            if not result.allowed:
                log_security_event(
                    "membership_limit_blocked", request=request, user=request.user,
                    outcome="denied", property_count=result.free_used,
                    limit=result.free_limit,
                )
                raise PermissionDenied(result.reason)
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        obj = serializer.save(
            owner=self.request.user,
            is_verified=False,
            verification_status="pending",
            rejection_reason="",
        )
        log_security_event(
            "property_create", request=self.request, user=self.request.user,
            property_id=obj.id,
        )
        email_events.send_property_submitted(obj)
        self._notify(
            obj.owner, "property", "Property listed in the Marketplace",
            f'"{obj.title}" is now live in the Property Marketplace. Legal '
            "verification and Property Protection are optional next steps.",
        )

    # -- update ------------------------------------------------------------
    def perform_update(self, serializer):
        instance = serializer.instance
        # Editing a previously-approved listing sends it back to review so it
        # can't be silently changed while still shown publicly as "Verified".
        resend_for_review = instance.is_verified
        obj = serializer.save()
        if resend_for_review and not _is_reviewer(self.request.user):
            Property.objects.filter(pk=obj.pk).update(
                is_verified=False, verification_status="pending", verified_at=None
            )
        log_security_event(
            "property_update", request=self.request, user=self.request.user,
            property_id=obj.id,
        )

    def perform_destroy(self, instance):
        log_security_event(
            "property_delete", request=self.request, user=self.request.user,
            property_id=instance.id,
        )
        instance.delete()

    # -- VERIFICATION MODULE: owner document management ------------------
    @action(detail=True, methods=["get", "post"], url_path="documents")
    def documents(self, request, pk=None):
        """List or upload verification documents for a property.

        Object-level guard: only the property owner (or an admin) may see or
        add documents - another normal user gets 404, not a leak.
        """
        obj = get_object_or_404(Property, pk=pk)
        if not _may_manage_verification(request.user, obj):
            raise Http404

        if request.method == "GET":
            data = PropertyDocumentSerializer(
                obj.documents.all(), many=True, context={"request": request}
            ).data
            return Response(data)

        if obj.documents.count() >= MAX_DOCUMENTS_PER_PROPERTY:
            raise ValidationError(
                f"A property can have at most {MAX_DOCUMENTS_PER_PROPERTY} documents. "
                "Contact support if you need to replace one."
            )
        serializer = PropertyDocumentSerializer(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        upload = request.data.get("file")
        doc = serializer.save(
            property=obj,
            original_name=getattr(upload, "name", "")[:255],
            status="uploaded",
        )
        log_security_event(
            "property_document_upload", request=request, user=request.user,
            property_id=obj.id, document_id=doc.id,
        )
        # A fresh upload on a rejected listing pulls it back into the queue.
        if obj.verification_status == "rejected":
            Property.objects.filter(pk=obj.pk).update(verification_status="pending")
        return Response(
            PropertyDocumentSerializer(doc, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["get"], url_path="verification")
    def verification(self, request, pk=None):
        """Full verification view for the owner / admin: timeline + docs +
        current state + rejection reason.
        """
        obj = get_object_or_404(
            Property.objects.prefetch_related("documents"), pk=pk
        )
        if not _may_manage_verification(request.user, obj):
            raise Http404
        return Response({
            "property_id": obj.id,
            "title": obj.title,
            "verification_status": obj.verification_status,
            "is_verified": obj.is_verified,
            "rejection_reason": obj.rejection_reason,
            "verified_at": obj.verified_at,
            "timeline": obj.verification_timeline(),
            "document_summary": obj.document_summary(),
            # Owner Identity Proof: only ever the masked last-4-digit form -
            # the full Aadhaar number is never collected or stored anywhere.
            "masked_aadhaar": (f"•••• {obj.aadhaar_last4}" if obj.aadhaar_last4 else ""),
            "documents": PropertyDocumentSerializer(
                obj.documents.all(), many=True, context={"request": request}
            ).data,
        })

    @action(detail=True, methods=["post"], url_path="submit")
    def submit(self, request, pk=None):
        """Owner (re)submits a property for verification after a rejection or
        correction request. Moves it back into the workflow at ``pending``.
        """
        obj = get_object_or_404(Property, pk=pk)
        if not _may_manage_verification(request.user, obj):
            raise Http404
        if obj.verification_status not in ("rejected", "pending"):
            raise ValidationError("This property is already under verification.")
        if not obj.documents.exists():
            raise ValidationError("Upload your documents before submitting.")

        Property.objects.filter(pk=obj.pk).update(
            verification_status="pending", rejection_reason="", is_verified=False,
        )
        obj.refresh_from_db()
        log_security_event(
            "property_resubmit", request=request, user=request.user,
            property_id=obj.id,
        )
        email_events.send_property_submitted(obj)
        self._notify(obj.owner, "property", "Property resubmitted",
                     f'"{obj.title}" was resubmitted for verification.')
        return Response(
            PropertySerializer(obj, context={"request": request}).data
        )

    # -- MARKETPLACE: contact the owner -----------------------------------
    @action(detail=True, methods=["post"], url_path="contact")
    def contact(self, request, pk=None):
        """Login-gated "contact owner" - relays a message via notification +
        email without ever exchanging either party's phone/email directly.
        """
        obj = get_object_or_404(Property, pk=pk)
        if obj.owner_id is None:
            raise Http404
        if obj.owner_id == request.user.id:
            raise ValidationError("You cannot contact yourself about your own listing.")

        serializer = PropertyContactSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = serializer.validated_data["message"]
        sender_name = getattr(request.user, "name", "") or request.user.email

        log_security_event(
            "property_contact", request=request, user=request.user, property_id=obj.id,
        )
        self._notify(
            obj.owner, "property", f'New enquiry about "{obj.title}"',
            f"{sender_name} sent a message: {message}",
        )
        email_events.send_property_contact_message(obj, sender_name=sender_name, message=message)
        return Response(
            {"detail": "Your message has been sent to the property owner."},
            status=status.HTTP_200_OK,
        )

    # -- VERIFICATION MODULE: admin actions ----------------------------
    @action(detail=True, methods=["post"], url_path="verify")
    def verify(self, request, pk=None):
        """Reviewer-only verification transitions (admin / legal expert).

        The frontend can *request* a decision; only this method applies it,
        only along VERIFICATION_TRANSITIONS, and every decision is audited.
        """
        obj = self.get_object()
        serializer = PropertyVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        decision = serializer.validated_data["action"]
        reason = serializer.validated_data.get("reason", "")
        old_status = obj.verification_status

        if old_status not in VERIFICATION_TRANSITIONS[decision]:
            raise ValidationError(
                f"'{decision}' is not allowed while verification is '{old_status}'."
            )

        if decision == "start_review":
            obj.verification_status = "in_review"
            obj.save(update_fields=["verification_status", "updated_at"])
            email_events.send_property_verification_started(obj)

        elif decision == "documents_received":
            obj.documents.filter(status="uploaded").update(status="received")
            if obj.verification_status == "pending":
                obj.verification_status = "in_review"
                obj.save(update_fields=["verification_status", "updated_at"])

        elif decision == "request_correction":
            # Bounce back to the owner without a hard rejection.
            obj.is_verified = False
            obj.verification_status = "rejected"
            obj.rejection_reason = reason
            obj.verified_at = None
            obj.save(update_fields=[
                "is_verified", "verification_status", "rejection_reason",
                "verified_at", "updated_at",
            ])
            obj.documents.exclude(status="verified").update(status="needs_correction")
            email_events.send_property_rejected(obj, reason=reason)
            self._notify(obj.owner, "property", "Correction requested",
                         f'"{obj.title}" needs changes: {reason}')

        elif decision == "approve":
            obj.is_verified = True
            obj.verification_status = "approved"
            obj.rejection_reason = ""
            obj.verified_at = timezone.now()
            obj.save(update_fields=[
                "is_verified", "verification_status", "rejection_reason",
                "verified_at", "updated_at",
            ])
            obj.documents.exclude(status="needs_correction").update(status="verified")
            email_events.send_property_approved(obj)
            self._notify(obj.owner, "property", "Property approved",
                         f'"{obj.title}" has been verified and is now live.')

        else:  # reject
            obj.is_verified = False
            obj.verification_status = "rejected"
            obj.rejection_reason = reason
            obj.verified_at = None
            obj.save(update_fields=[
                "is_verified", "verification_status", "rejection_reason",
                "verified_at", "updated_at",
            ])
            email_events.send_property_rejected(obj, reason=reason)
            self._notify(obj.owner, "property", "Property not approved",
                         f'"{obj.title}" was not approved. Reason: {reason}')

        log_security_event(
            "property_verify", request=request, user=request.user,
            property_id=obj.id, decision=decision, previous=old_status,
        )
        return Response(
            PropertySerializer(obj, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["patch"], url_path=r"documents/(?P<doc_id>\d+)/review")
    def review_document(self, request, pk=None, doc_id=None):
        """Reviewer sets a single document's review status + note."""
        doc = get_object_or_404(PropertyDocument, pk=doc_id, property_id=pk)
        new_status = request.data.get("status")
        if new_status not in dict(PropertyDocument.STATUS_CHOICES):
            raise ValidationError({"status": "Invalid document status."})
        doc.status = new_status
        doc.reviewer_note = (request.data.get("reviewer_note") or "")[:500]
        doc.reviewed_at = timezone.now()
        doc.save(update_fields=["status", "reviewer_note", "reviewed_at"])
        log_security_event(
            "property_document_review", request=request, user=request.user,
            property_id=int(pk), document_id=doc.id, status=new_status,
        )
        return Response(
            PropertyDocumentSerializer(doc, context={"request": request}).data
        )

    # -- helpers ---------------------------------------------------------
    @staticmethod
    def _notify(user, notification_type, title, message):
        if user is None:
            return
        try:
            from dashboard.models import Notification

            Notification.objects.create(
                user=user, title=title, message=message,
                notification_type=notification_type,
            )
        except Exception:  # pragma: no cover
            logger.exception("failed to create property notification")


# ============================================================
# PRIVATE DOCUMENT DOWNLOAD
#
# GET /api/properties/documents/<id>/download/
#
# Verification documents are never served from a public media URL. They are
# streamed only to the property owner or a reviewer, checked per request.
# ============================================================

class PropertyDocumentDownloadView(APIView):

    permission_classes = [IsAuthenticated]

    def get(self, request, doc_id):
        doc = get_object_or_404(
            PropertyDocument.objects.select_related("property"), pk=doc_id
        )
        user = request.user
        if not _may_manage_verification(user, doc.property):
            # Do not reveal that the document exists.
            raise Http404

        log_security_event(
            "property_document_download", request=request, user=user,
            property_id=doc.property_id, document_id=doc.id,
        )
        try:
            handle = doc.file.open("rb")
        except FileNotFoundError:
            raise Http404
        response = FileResponse(handle, as_attachment=True,
                                filename=doc.original_name or doc.file.name.rsplit("/", 1)[-1])
        response["Cache-Control"] = "no-store"
        return response
