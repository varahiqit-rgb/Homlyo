import logging

from django.core.cache import cache
from decimal import Decimal, InvalidOperation

from django.db.models import Count, Min, Q
from django.db.models.functions import Lower
from django.http import FileResponse, Http404
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.response import Response
from rest_framework.settings import api_settings
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import IsOwnerOrAdmin, IsVerificationReviewer, is_admin_user
from accounts.security import log_security_event
from emails import events as email_events

from .categories import CATEGORIES, CATEGORY_KEYS, category_counts, category_q
from .currency import get_rates
from .india import STATES_AND_UTS, normalize_state
from .insights import build_insights, record_view
from .models import (
    ListingReport, Property, PropertyDocument, PropertyEnquiry, PropertyImage, SiteVisit,
)
from .serializers import (
    ListingReportSerializer,
    PropertyContactSerializer,
    SiteVisitResponseSerializer,
    SiteVisitSerializer,
    PropertyDocumentSerializer,
    PropertyEnquirySerializer,
    PropertyImageSerializer,
    PropertyListSerializer,
    PropertyPreviewSerializer,
    PropertySerializer,
    PropertyVerifySerializer,
)
from .services import PropertyPostingEntitlementService

logger = logging.getLogger("homlyo")


def visible_to(qs, user):
    """Listings ``user`` may see: listings on moderation hold are visible
    only to their owner, admins and the legal review team."""
    if is_admin_user(user) or _is_reviewer(user):
        return qs
    if user.is_authenticated:
        return qs.filter(Q(moderation_hold=False) | Q(owner=user))
    return qs.filter(moderation_hold=False)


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

# Documents an owner must upload before requesting verification
# (the same two the Verification page marks as required).
REQUIRED_VERIFICATION_DOCS = ("ownership", "address_proof")

# Public, anonymous Home Page preview + location facets are identical for
# every visitor, so they are cached briefly and invalidated on any listing
# change (see properties.signals).
PREVIEW_CACHE_KEY = "properties:preview:v3"
LOCATIONS_CACHE_KEY = "properties:locations:v1"
AREA_MIN_SAMPLE = 3
CATEGORIES_CACHE_KEY = "properties:categories:v1"
PUBLIC_CACHE_SECONDS = 120
# Map search shows every match with a map position, up to this many pins.
MAP_PIN_LIMIT = 500

# Home Page preview: how many cards a caller may ask for (?limit=). A fixed
# set keeps the number of cache entries small and known (see
# public_listing_cache_keys, used by properties.signals for invalidation).
PREVIEW_LIMITS = (6, 12)
PREVIEW_DEFAULT_LIMIT = 6

# Home Page "Recently listed": newest N overall and newest N per category.
RECENT_PER_CATEGORY = 5
RECENT_CACHE_KEY = "properties:recent:v1"


def _preview_cache_key(category, limit):
    return f"{PREVIEW_CACHE_KEY}:{category or 'all'}:{limit}"


def public_listing_cache_keys():
    """Every cached public listing payload, for invalidation on any change."""
    keys = [LOCATIONS_CACHE_KEY, CATEGORIES_CACHE_KEY, RECENT_CACHE_KEY]
    for category in (None, *CATEGORY_KEYS):
        keys.extend(_preview_cache_key(category, limit) for limit in PREVIEW_LIMITS)
    return keys

# "-id"/"id" tie-breakers keep page boundaries stable when several
# listings share a timestamp / price / area (no row on two pages).
ORDERINGS = {
    "newest": ("-created_at", "-id"),
    "oldest": ("created_at", "id"),
    "price_asc": ("price", "-created_at", "-id"),
    "price_desc": ("-price", "-created_at", "-id"),
    "area_asc": ("area", "-created_at", "-id"),
    "area_desc": ("-area", "-created_at", "-id"),
}
DEFAULT_ORDERING = ORDERINGS["newest"]

VALID_PROPERTY_TYPES = frozenset(key for key, _ in Property.PROPERTY_TYPES)
LISTING_STATUSES = frozenset(key for key, _ in Property.STATUS_CHOICES)


def _decimal_param(params, name):
    """A non-negative decimal query parameter, or None when absent/invalid
    (discovery filters ignore bad input instead of erroring)."""
    raw = (params.get(name) or "").strip()
    if not raw:
        return None
    try:
        value = Decimal(raw)
    except (InvalidOperation, ValueError):
        return None
    if not value.is_finite() or value < 0:
        return None
    return value


VALID_FURNISHING = frozenset(key for key, _ in Property.FURNISHING_CHOICES)
VALID_FACING = frozenset(key for key, _ in Property.FACING_CHOICES)
VALID_AVAILABILITY = frozenset(key for key, _ in Property.AVAILABILITY_CHOICES)
VALID_LISTED_BY = frozenset(key for key, _ in Property.LISTED_BY_CHOICES)
VALID_AMENITIES = frozenset(Property.AMENITY_KEYS)
MAX_AMENITY_FILTERS = 10
MAX_SEARCH_WORDS = 8


def _set_param(params, name, valid):
    """Comma-separated choice keys. None when the parameter is absent;
    an empty set when every value is unknown (then the filter matches
    nothing rather than silently widening the search)."""
    raw = (params.get(name) or "").strip()
    if not raw:
        return None
    return {v.strip() for v in raw.split(",") if v.strip()} & valid


def _date_param(params, name):
    from datetime import date

    raw = (params.get(name) or "").strip()
    try:
        return date.fromisoformat(raw) if raw else None
    except ValueError:
        return None


def _int_param(params, name, maximum=99):
    raw = (params.get(name) or "").strip()
    if not raw.isdigit():
        return None
    return min(int(raw), maximum)


class MarketplacePagination(PageNumberPagination):
    """Default page size unchanged (settings PAGE_SIZE); clients may ask
    for ?page_size= up to 50 (the Property Finder uses 12)."""

    page_size_query_param = "page_size"
    max_page_size = 50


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
    pagination_class = MarketplacePagination

    def get_permissions(self):
        if self.action in ("update", "partial_update", "destroy"):
            return [IsAuthenticatedOrReadOnly(), IsOwnerOrAdmin()]
        if self.action in ("verify", "review_document"):
            return [IsVerificationReviewer()]
        if self.action in ("documents", "verification", "submit", "contact",
                           "request_verification", "manage_image", "report", "request_visit",
                           "insights"):
            return [IsAuthenticated()]
        if self.action == "images":
            if self.request.method == "GET":
                return [IsAuthenticatedOrReadOnly()]
            return [IsAuthenticated()]
        if self.action in ("preview", "locations", "categories", "exchange_rates", "area_stats", "map_pins"):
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
        if self.action in ("report", "request_visit") and                 ScopedRateThrottle in api_settings.DEFAULT_THROTTLE_CLASSES:
            self.throttle_scope = "report_listing" if self.action == "report" else "site_visit"
            return [ScopedRateThrottle()]
        return super().get_throttles()

    def get_serializer_class(self):
        if self.action == "list":
            return PropertyListSerializer
        return PropertySerializer

    # -- queryset + public visibility + discovery filters ----------------
    def get_queryset(self):
        qs = Property.objects.select_related("owner", "owner__professional_profile")
        # Only the full serializer reads documents (timeline, summary, list);
        # the list serializer never does, so don't prefetch them there.
        if self.action != "list":
            qs = qs.prefetch_related("documents", "gallery")
        user = self.request.user
        params = self.request.query_params

        # Property Marketplace: every listed property is publicly visible
        # regardless of legal-verification state. "mine=1" still narrows to
        # the caller's own listings (any state); admins keep "all=1" as a
        # no-op alias since the base queryset is already everything.
        if user.is_authenticated and params.get("mine") == "1":
            base = qs.filter(owner=user)
            if self.action == "list":
                base = self._with_correction_flag(base)
        else:
            base = visible_to(qs, user)

        if self.action == "list" and params.get("queue") == "verification":
            return self._with_correction_flag(self._verification_queue(base, params))

        return self._apply_discovery_filters(base, params)

    @staticmethod
    def _with_correction_flag(qs):
        """Owner's own list / reviewers' queue only: whether the legal team
        marked any document "needs correction", so a list can tell "more
        information required" from a plain rejection without a per-row query."""
        from django.db.models import Exists, OuterRef

        return qs.annotate(docs_need_correction=Exists(
            PropertyDocument.objects.filter(property=OuterRef("pk"), status="needs_correction")
        ))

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
        # "use" stays filterable so legacy personal-use listings remain
        # reachable (admin, owners); it is no longer offered for new ones.
        # One purpose, or a comma-separated set ("rent,lease" is the
        # Rent / Lease search). Unknown values are dropped; if none remain
        # the filter is ignored, as before.
        purposes = {p.strip() for p in (params.get("purpose") or "").split(",")} & {"sale", "rent", "lease", "use"}
        if purposes:
            qs = qs.filter(purpose__in=purposes)

        # Marketplace category (properties/categories.py). Unknown keys are
        # ignored, like every other discovery filter.
        cat_filter = category_q(params.get("category") or "")
        if cat_filter is not None:
            qs = qs.filter(cat_filter)

        # One type, or a comma-separated set (e.g. "office,shop"). Unknown
        # values are dropped; if none remain the filter matches nothing
        # rather than silently widening the search.
        ptype = (params.get("property_type") or "").strip()
        if ptype:
            wanted = {t.strip() for t in ptype.split(",") if t.strip()}
            qs = qs.filter(property_type__in=wanted & VALID_PROPERTY_TYPES)

        vstatus = params.get("verification_status")
        if vstatus in {"pending", "in_review", "approved", "rejected"}:
            qs = qs.filter(verification_status=vstatus)

        # Listing availability (available / sold / rented).
        lstatus = params.get("status")
        if lstatus in LISTING_STATUSES:
            qs = qs.filter(status=lstatus)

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
        # Every word must appear somewhere, so "Baner, Pune" finds listings
        # whose locality is Baner and city is Pune.
        for word in search.replace(",", " ").split()[:MAX_SEARCH_WORDS]:
            qs = qs.filter(
                Q(title__icontains=word)
                | Q(description__icontains=word)
                | Q(location__icontains=word)
                | Q(locality__icontains=word)
                | Q(city__icontains=word)
                | Q(state__icontains=word)
                | Q(project_name__icontains=word)
                | Q(pincode=word)
            )

        # New Projects / Gated Communities: project or community name.
        project = (params.get("project") or "").strip()
        if project:
            qs = qs.filter(project_name__icontains=project)

        # -- residential: bedrooms / bathrooms ------------------------------
        min_beds = _int_param(params, "min_bedrooms")
        if min_beds is not None:
            qs = qs.filter(bedrooms__gte=min_beds)
        max_beds = _int_param(params, "max_bedrooms")
        if max_beds is not None:
            qs = qs.filter(bedrooms__lte=max_beds)
        min_baths = _int_param(params, "min_bathrooms")
        if min_baths is not None:
            qs = qs.filter(bathrooms__gte=min_baths)

        # -- HOMLYO-3: detail filters (fields from migration 0009) ---------
        for field, param, valid in (
            ("furnishing__in", "furnishing", VALID_FURNISHING),
            ("facing__in", "facing", VALID_FACING),
            ("availability__in", "availability", VALID_AVAILABILITY),
            ("listed_by__in", "listed_by", VALID_LISTED_BY),
        ):
            wanted = _set_param(params, param, valid)
            if wanted is not None:
                qs = qs.filter(**{field: wanted})

        # Possession by a date: ready to move, or available on/before it.
        possession_by = _date_param(params, "possession_by")
        if possession_by is not None:
            qs = qs.filter(Q(availability="ready") | Q(available_from__lte=possession_by))

        min_parking = _int_param(params, "min_parking", maximum=50)
        if min_parking:
            qs = qs.filter(parking__gte=min_parking)

        if (params.get("negotiable") or "").strip().lower() in {"1", "true", "yes"}:
            qs = qs.filter(price_negotiable=True)

        # Amenities: listing must have ALL of them. Matched on the quoted
        # key so "parking" never matches "visitor_parking".
        amenities = _set_param(params, "amenities", VALID_AMENITIES)
        if amenities is not None:
            if not amenities:
                qs = qs.none()
            for key in sorted(amenities)[:MAX_AMENITY_FILTERS]:
                qs = qs.filter(amenities__icontains=f'"{key}"')

        # -- budget and area (built-up area; land area for plots) ----------
        for field, param in (
            ("price__gte", "min_price"), ("price__lte", "max_price"),
            ("area__gte", "min_area"), ("area__lte", "max_area"),
        ):
            value = _decimal_param(params, param)
            if value is not None:
                qs = qs.filter(**{field: value})

        ordering = ORDERINGS.get(params.get("ordering") or "")
        return qs.order_by(*(ordering or DEFAULT_ORDERING))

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

    def retrieve(self, request, *args, **kwargs):
        response = super().retrieve(request, *args, **kwargs)
        try:
            record_view(request, self.get_object())
        except Exception:  # pragma: no cover - insights must never break a page
            logger.exception("Could not record a listing view")
        return response

    @action(detail=False, methods=["get"], url_path="insights")
    def insights(self, request):
        """Views, saves, enquiries and visits for the caller's own listings."""
        return Response(build_insights(request.user))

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
        # ?category=<key> (properties/categories.py) and ?limit=6|12.
        # Anything else falls back to the defaults rather than erroring.
        category = request.query_params.get("category") or None
        if category not in CATEGORY_KEYS:
            category = None
        try:
            limit = int(request.query_params.get("limit") or PREVIEW_DEFAULT_LIMIT)
        except (TypeError, ValueError):
            limit = PREVIEW_DEFAULT_LIMIT
        if limit not in PREVIEW_LIMITS:
            limit = PREVIEW_DEFAULT_LIMIT

        cache_key = _preview_cache_key(category, limit)
        anonymous = not request.user.is_authenticated
        if anonymous:
            cached = cache.get(cache_key)
            if cached is not None:
                return Response(cached)

        qs = Property.objects.filter(moderation_hold=False).order_by("-created_at")
        if category:
            qs = qs.filter(category_q(category))
        rows = list(qs[:limit])
        protected_ids = self._protected_ids([p.id for p in rows])
        data = PropertyPreviewSerializer(
            rows, many=True, context={"request": request, "protected_ids": protected_ids}
        ).data
        if anonymous:
            cache.set(cache_key, data, PUBLIC_CACHE_SECONDS)
        return Response(data)

    @action(detail=False, methods=["get"], url_path="recent", permission_classes=[AllowAny])
    def recent(self, request):
        """Home Page "Recently listed": the newest listings overall and the
        newest per marketplace category, in one response.

        {"per_category": 5,
         "latest": [<= 5 newest],
         "categories": [{"key", "label", "count", "results": [<= 5 newest]}]}

        Only categories that have listings are returned, in the marketplace
        order. Same minimal public serializer as ``preview`` (no owner or
        contact data); real listings only.
        """
        anonymous = not request.user.is_authenticated
        if anonymous:
            cached = cache.get(RECENT_CACHE_KEY)
            if cached is not None:
                return Response(cached)

        n = RECENT_PER_CATEGORY
        newest = Property.objects.filter(moderation_hold=False).order_by("-created_at", "-id")
        counts = category_counts()
        latest = list(newest[:n])
        groups = [
            (c, list(newest.filter(category_q(c["key"]))[:n]))
            for c in CATEGORIES if counts[c["key"]]
        ]
        all_ids = {p.id for p in latest} | {p.id for _, rows in groups for p in rows}
        context = {"request": request, "protected_ids": self._protected_ids(list(all_ids))}

        def serialize(rows):
            return PropertyPreviewSerializer(rows, many=True, context=context).data

        data = {
            "per_category": n,
            "latest": serialize(latest),
            "categories": [
                {"key": c["key"], "label": c["label"], "count": counts[c["key"]], "results": serialize(rows)}
                for c, rows in groups
            ],
        }
        if anonymous:
            cache.set(RECENT_CACHE_KEY, data, PUBLIC_CACHE_SECONDS)
        return Response(data)

    # -- marketplace categories (public) --------------------------------
    @action(detail=False, methods=["get"], url_path="categories", permission_classes=[AllowAny])
    def categories(self, request):
        """The marketplace categories with live listing counts (Home Page
        category cards, navigation). Counts only - no listing data."""
        data = cache.get(CATEGORIES_CACHE_KEY)
        if data is None:
            counts = category_counts()
            data = [{**c, "count": counts[c["key"]]} for c in CATEGORIES]
            cache.set(CATEGORIES_CACHE_KEY, data, PUBLIC_CACHE_SECONDS)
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
                for row in Property.objects.filter(moderation_hold=False).values("state").annotate(n=Count("id"))
            }
            cities = {}
            city_rows = (
                Property.objects.filter(moderation_hold=False).annotate(city_key=Lower("city"))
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

    @action(detail=False, methods=["get"], url_path="map-pins", permission_classes=[AllowAny])
    def map_pins(self, request):
        """GET /properties/map-pins/?<same filters as the list>

        Every visible match that has a map position (not just one page), as
        small pin records, newest first, capped at MAP_PIN_LIMIT. No owner
        identity or contact details.
        """
        qs = (
            self.filter_queryset(self.get_queryset())
            .filter(latitude__isnull=False, longitude__isnull=False)
            .order_by("-created_at")
        )
        total = qs.count()
        rows = list(qs.values(
            "id", "title", "latitude", "longitude", "price", "purpose",
            "property_type", "city", "locality", "is_verified",
        )[:MAP_PIN_LIMIT])
        for r in rows:
            r["latitude"] = float(r["latitude"])
            r["longitude"] = float(r["longitude"])
            r["price"] = str(r["price"]) if r["price"] is not None else None
            r["verified"] = r.pop("is_verified")
        return Response({"count": total, "limit": MAP_PIN_LIMIT, "truncated": total > MAP_PIN_LIMIT, "results": rows})

    @action(detail=False, methods=["get"], url_path="area-stats", permission_classes=[AllowAny])
    def area_stats(self, request):
        """Facts about one city (optionally one locality), from live listings.

        ?city=<name or slug>&locality=<name or slug>. Price figures are
        given only when at least AREA_MIN_SAMPLE comparable listings exist,
        so one listing never passes for "the area rate"."""
        def unslug(v):
            return " ".join(str(v or "").replace("-", " ").split())[:100]

        city, locality = unslug(request.query_params.get("city")), unslug(request.query_params.get("locality"))
        if len(city) < 2:
            raise ValidationError({"city": "Choose a city."})
        key = f"properties:area-stats:v1:{city.lower()}:{locality.lower()}"
        data = cache.get(key)
        if data is None:
            qs = Property.objects.filter(moderation_hold=False, city__iexact=city)
            city_qs = qs
            if locality:
                qs = qs.filter(locality__iexact=locality)

            def per_sqft(purpose):
                rows = [float(p) / float(a) for p, a in
                        qs.filter(purpose=purpose, area__gt=0).values_list("price", "area")[:5000]]
                rows.sort()
                if len(rows) < AREA_MIN_SAMPLE:
                    return {"sample": len(rows)}
                mid = len(rows) // 2
                median = rows[mid] if len(rows) % 2 else (rows[mid - 1] + rows[mid]) / 2
                return {"sample": len(rows), "median": round(median), "low": round(rows[0]), "high": round(rows[-1])}

            def rents():
                rows = sorted(float(p) for p in qs.filter(purpose="rent").values_list("price", flat=True)[:5000])
                if len(rows) < AREA_MIN_SAMPLE:
                    return {"sample": len(rows)}
                mid = len(rows) // 2
                median = rows[mid] if len(rows) % 2 else (rows[mid - 1] + rows[mid]) / 2
                return {"sample": len(rows), "median": round(median), "low": round(rows[0]), "high": round(rows[-1])}

            first = city_qs.order_by("id").values("city", "state").first()
            localities = (
                city_qs.exclude(locality="").annotate(key=Lower("locality"))
                .values("key").annotate(n=Count("id"), name=Min("locality")).order_by("-n", "key")[:40]
            )
            data = {
                "city": first["city"].strip().title() if first else city.title(),
                "state": first["state"] if first else "",
                "locality": locality.title(),
                "count": qs.count(),
                "verified": qs.filter(is_verified=True).count(),
                "by_purpose": dict(qs.values_list("purpose").annotate(n=Count("id"))),
                "by_type": dict(qs.values_list("property_type").annotate(n=Count("id"))),
                "sale_per_sqft": per_sqft("sale"),
                "rent_monthly": rents(),
                "min_sample": AREA_MIN_SAMPLE,
                "localities": [{"name": r["name"].strip().title(), "count": r["n"]} for r in localities],
            }
            cache.set(key, data, PUBLIC_CACHE_SECONDS)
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
        # One create at a time per account: a double-clicked "Publish" (two
        # requests in flight) must not slip past the duplicate check in
        # PropertySerializer.validate and create the same listing twice.
        from django.contrib.auth import get_user_model
        from django.db import transaction

        with transaction.atomic():
            get_user_model().objects.select_for_update().filter(pk=request.user.pk).first()
            return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        # Verification is opt-in (Homlyo-2 Phase 4): a new listing starts at
        # "not_requested" and only enters the legal queue when the owner asks
        # (request_verification below).
        obj = serializer.save(
            owner=self.request.user,
            is_verified=False,
            verification_status="not_requested",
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
        # Marking it sold / rented / available again (My Properties) changes
        # nothing that was verified, so a status-only update keeps the badge.
        status_only = set(serializer.validated_data) <= {"status"}
        resend_for_review = instance.is_verified and not status_only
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
        if obj.verification_status == "not_requested":
            raise ValidationError("Request verification for this property first.")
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
        email_events.send_property_verification_requested(obj)
        self._notify(obj.owner, "property", "Property resubmitted",
                     f'"{obj.title}" was resubmitted for verification.')
        return Response(
            PropertySerializer(obj, context={"request": request}).data
        )

    @action(detail=True, methods=["post"], url_path="request-verification")
    def request_verification(self, request, pk=None):
        """Owner opts a listing in to Property Verification.

        Owner only (not even a reviewer may opt in on someone's behalf), an
        explicit ``{"confirm": true}``, and the required documents must be
        uploaded. Moves ``not_requested -> pending``; from there the existing
        legal-team workflow (verify / review_document) takes over unchanged.
        """
        obj = get_object_or_404(Property, pk=pk)
        if obj.owner_id != request.user.id:
            raise Http404
        if request.data.get("confirm") is not True:
            raise ValidationError({"confirm": "Confirm that you want to request verification."})
        if obj.verification_status != "not_requested":
            raise ValidationError("Verification has already been requested for this property.")
        uploaded = set(obj.documents.values_list("doc_type", flat=True))
        missing = [d for d in REQUIRED_VERIFICATION_DOCS if d not in uploaded]
        if missing:
            labels = dict(PropertyDocument.DOC_TYPES)
            raise ValidationError({
                "documents": "Upload these documents first: "
                + ", ".join(labels[d] for d in missing) + ".",
            })
        Property.objects.filter(pk=obj.pk, verification_status="not_requested").update(
            verification_status="pending", rejection_reason="", is_verified=False,
        )
        obj.refresh_from_db()
        log_security_event(
            "property_verification_request", request=request, user=request.user,
            property_id=obj.id,
        )
        email_events.send_property_verification_requested(obj)
        self._notify(obj.owner, "property", "Verification requested",
                     f'"{obj.title}" is now in the legal verification queue.')
        return Response(PropertySerializer(obj, context={"request": request}).data)

    # -- GALLERY: extra photos + floor plans -------------------------------
    @action(detail=True, methods=["get", "post"], url_path="images")
    def images(self, request, pk=None):
        """List (public, like the listing) or upload (owner / admin) a
        gallery photo or floor plan. Same validation as the cover photo."""
        obj = get_object_or_404(Property, pk=pk)
        if request.method == "GET":
            return Response(PropertyImageSerializer(
                obj.gallery.all(), many=True, context={"request": request}
            ).data)

        if not (obj.owner_id == request.user.id or is_admin_user(request.user)):
            raise PermissionDenied("You can only add photos to your own listing.")
        serializer = PropertyImageSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        kind = serializer.validated_data.get("kind", "photo")
        limit = PropertyImage.MAX_FLOOR_PLANS if kind == "floor_plan" else PropertyImage.MAX_PHOTOS
        existing = obj.gallery.filter(kind=kind)
        if existing.count() >= limit:
            noun = "floor plans" if kind == "floor_plan" else "gallery photos"
            raise ValidationError({"image": f"A listing can have at most {limit} {noun}."})
        position = serializer.validated_data.get("position")
        if position is None:
            position = existing.count()
        img = serializer.save(property=obj, position=position)
        img.refresh_from_db()
        log_security_event(
            "property_image_upload", request=request, user=request.user,
            property_id=obj.id, image_id=img.id, kind=kind,
        )
        return Response(
            PropertyImageSerializer(img, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["patch", "delete"], url_path=r"images/(?P<image_id>\d+)")
    def manage_image(self, request, pk=None, image_id=None):
        """Owner / admin: change a caption or order (PATCH), or remove (DELETE)."""
        obj = get_object_or_404(Property, pk=pk)
        if not (obj.owner_id == request.user.id or is_admin_user(request.user)):
            raise Http404
        img = get_object_or_404(PropertyImage, pk=image_id, property=obj)
        if request.method == "DELETE":
            img.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        data = {k: v for k, v in request.data.items() if k in ("caption", "position")}
        serializer = PropertyImageSerializer(img, data=data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    # -- MARKETPLACE: contact the owner -----------------------------------
    @action(detail=True, methods=["post"], url_path="contact")
    def contact(self, request, pk=None):
        """Login-gated "contact owner" - relays a message via notification +
        email without ever exchanging either party's phone/email directly.
        """
        obj = get_object_or_404(visible_to(Property.objects.all(), request.user), pk=pk)
        if obj.owner_id is None:
            raise Http404
        if obj.owner_id == request.user.id:
            raise ValidationError("You cannot contact yourself about your own listing.")

        serializer = PropertyContactSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = serializer.validated_data["message"]
        # Display name only: the sender's e-mail is never relayed.
        sender_name = (getattr(request.user, "name", "") or "").strip() or "A HOMLYO member"

        # Homlyo-2: the enquiry is now stored, so both parties can find it
        # in their dashboard (Enquiries). Notification + e-mail unchanged.
        enquiry = PropertyEnquiry.objects.create(
            property=obj, property_title=obj.title[:200], sender=request.user,
            recipient=obj.owner, message=message,
        )
        log_security_event(
            "property_contact", request=request, user=request.user, property_id=obj.id,
            enquiry_id=enquiry.id,
        )
        self._notify(
            obj.owner, "property", f'New enquiry about "{obj.title}"',
            f"{sender_name} sent a message: {message}",
        )
        email_events.send_property_contact_message(obj, sender_name=sender_name, message=message)
        return Response(
            {
                "detail": "Your message has been sent to the property owner.",
                "enquiry_id": enquiry.id,
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="report")
    def report(self, request, pk=None):
        """Report a suspicious / misleading listing to HOMLYO admins. The
        owner is never told who reported it."""
        obj = get_object_or_404(visible_to(Property.objects.all(), request.user), pk=pk)
        if obj.owner_id == request.user.id:
            raise ValidationError("You cannot report your own listing.")
        if ListingReport.objects.filter(property=obj, reporter=request.user,
                                        status__in=["open", "reviewing"]).exists():
            raise ValidationError({"detail": "You have already reported this listing. "
                                             "Our team is reviewing it."})
        ser = ListingReportSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        report = ser.save(property=obj, property_title=obj.title[:200], reporter=request.user)
        log_security_event("listing_reported", request=request, user=request.user,
                           property_id=obj.id, report_id=report.id, reason=report.reason)
        return Response(ListingReportSerializer(report).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="visits")
    def request_visit(self, request, pk=None):
        """Ask the owner for an in-person site visit (owner must confirm)."""
        obj = get_object_or_404(visible_to(Property.objects.all(), request.user), pk=pk)
        if obj.owner_id is None:
            raise Http404
        if obj.owner_id == request.user.id:
            raise ValidationError("You cannot request a visit to your own listing.")
        if obj.status != "available":
            raise ValidationError({"detail": "This property is no longer available."})
        if SiteVisit.objects.filter(property=obj, visitor=request.user,
                                    status__in=SiteVisit.ACTIVE).exists():
            raise ValidationError({"detail": "You already have a visit request for this property."})
        data = {**dict(request.data.items()), "property_id": obj.id}
        ser = SiteVisitSerializer(data=data, context=self.get_serializer_context())
        ser.is_valid(raise_exception=True)
        ser.validated_data.pop("property_id", None)
        visit = ser.save(property=obj, property_title=obj.title[:200], visitor=request.user,
                         owner=obj.owner)
        visitor_name = (getattr(request.user, "name", "") or "").strip() or "A HOMLYO member"
        self._notify(
            obj.owner, "property", f'Site visit requested: "{obj.title}"',
            f"{visitor_name} would like to visit on {visit.preferred_date:%d %b %Y} "
            f"({visit.get_preferred_slot_display()}). Open Site visits to confirm or decline.",
        )
        log_security_event("site_visit_requested", request=request, user=request.user,
                           property_id=obj.id, visit_id=visit.id)
        return Response(SiteVisitSerializer(visit, context=self.get_serializer_context()).data,
                        status=status.HTTP_201_CREATED)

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


# ============================================================
# PROPERTY ENQUIRIES  (Homlyo-2 Phase 3 - dashboard Enquiries)
#
# GET   /api/properties/enquiries/?box=received|sent&status=&q=&page=
# GET   /api/properties/enquiries/<id>/
# PATCH /api/properties/enquiries/<id>/      {"status": "read"|"closed"|"new"}
# GET   /api/properties/enquiries/counts/
#
# Created only by POST /api/properties/properties/<id>/contact/.
# Every user sees only enquiries they sent or received; another user's
# enquiry is a 404 (its existence is not revealed). Admins may pass
# ?scope=all to see every enquiry (read-only oversight). Only the
# recipient - or an admin - may change the status.
# ============================================================

class PropertyEnquiryViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = PropertyEnquirySerializer
    permission_classes = [IsAuthenticated]
    pagination_class = MarketplacePagination
    http_method_names = ["get", "patch", "head", "options"]

    def _scope_all(self):
        if self.request.query_params.get("scope") != "all":
            return False
        if not is_admin_user(self.request.user):
            raise PermissionDenied("Only administrators can view all enquiries.")
        return True

    def get_queryset(self):
        user = self.request.user
        qs = PropertyEnquiry.objects.select_related("sender", "recipient", "property")
        if not self._scope_all():
            qs = qs.filter(Q(sender=user) | Q(recipient=user))

        if self.action != "list":
            return qs

        params = self.request.query_params
        box = params.get("box")
        if box == "received":
            qs = qs.filter(recipient=user)
        elif box == "sent":
            qs = qs.filter(sender=user)

        state = params.get("status")
        if state in dict(PropertyEnquiry.STATUS_CHOICES):
            qs = qs.filter(status=state)

        search = (params.get("q") or "").strip()
        if search:
            qs = qs.filter(Q(property_title__icontains=search) | Q(message__icontains=search))

        return qs.order_by("-created_at", "-id")

    def perform_update(self, serializer):
        enquiry = serializer.instance
        user = self.request.user
        if enquiry.recipient_id != user.id and not is_admin_user(user):
            raise PermissionDenied("Only the listing owner can update this enquiry.")
        new_status = serializer.validated_data.get("status", enquiry.status)
        extra = {}
        if new_status != "new" and enquiry.read_at is None:
            extra["read_at"] = timezone.now()
        if new_status == "new":
            extra["read_at"] = None
        serializer.save(**extra)
        log_security_event(
            "property_enquiry_status", request=self.request, user=user,
            enquiry_id=enquiry.id, status=new_status,
        )

    @action(detail=False, methods=["get"], url_path="counts")
    def counts(self, request):
        """Badge numbers for the signed-in user's own enquiries."""
        user = request.user
        totals = PropertyEnquiry.objects.aggregate(
            received=Count("id", filter=Q(recipient=user)),
            received_new=Count("id", filter=Q(recipient=user, status="new")),
            sent=Count("id", filter=Q(sender=user)),
        )
        return Response(totals)


class SiteVisitViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Site visits the caller requested (visitor) or received (owner).

    ?role=visitor|owner narrows the list. Transitions:
    owner   : requested -> confirmed | declined ; confirmed -> completed | declined
    visitor : requested | confirmed -> cancelled
    """

    serializer_class = SiteVisitSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = MarketplacePagination

    def get_queryset(self):
        user = self.request.user
        qs = SiteVisit.objects.select_related("property", "visitor", "owner")
        role = self.request.query_params.get("role")
        if role == "visitor":
            qs = qs.filter(visitor=user)
        elif role == "owner":
            qs = qs.filter(owner=user)
        else:
            qs = qs.filter(Q(visitor=user) | Q(owner=user))
        st = self.request.query_params.get("status")
        if st in dict(SiteVisit.STATUS_CHOICES):
            qs = qs.filter(status=st)
        return qs

    def _transition(self, request, pk, actor, allowed_from, new_status):
        visit = get_object_or_404(self.get_queryset(), pk=pk)
        if getattr(visit, f"{actor}_id") != request.user.id:
            raise PermissionDenied("Only the %s can do this." % actor)
        if visit.status not in allowed_from:
            raise ValidationError({"detail": f"A {visit.get_status_display().lower()} visit can't be changed this way."})
        resp = SiteVisitResponseSerializer(data=request.data)
        resp.is_valid(raise_exception=True)
        visit.status = new_status
        fields = ["status", "updated_at"]
        if actor == "owner":
            if "confirmed_time" in resp.validated_data and new_status == "confirmed":
                visit.confirmed_time = resp.validated_data["confirmed_time"]
                fields.append("confirmed_time")
            if "owner_note" in resp.validated_data:
                visit.owner_note = resp.validated_data["owner_note"].strip()
                fields.append("owner_note")
        visit.save(update_fields=fields)
        from dashboard.models import Notification

        other = visit.visitor if actor == "owner" else visit.owner
        Notification.objects.create(
            user=other, notification_type="property",
            title=f'Site visit {visit.get_status_display().lower()}: "{visit.property_title}"',
            message=(f"Visit on {visit.preferred_date:%d %b %Y} ({visit.get_preferred_slot_display()})"
                     + (f" at {visit.confirmed_time:%I:%M %p}" if visit.confirmed_time and new_status == "confirmed" else "")
                     + (f". Note: {visit.owner_note}" if actor == "owner" and visit.owner_note else ".")),
        )
        return Response(self.get_serializer(visit).data)

    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        return self._transition(request, pk, "owner", ("requested",), "confirmed")

    @action(detail=True, methods=["post"])
    def decline(self, request, pk=None):
        return self._transition(request, pk, "owner", ("requested", "confirmed"), "declined")

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        return self._transition(request, pk, "owner", ("confirmed",), "completed")

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return self._transition(request, pk, "visitor", ("requested", "confirmed"), "cancelled")
