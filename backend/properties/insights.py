"""Listing insights for listers: page views, saves, enquiries and site visits.

Views are counted per listing per day. A viewer is counted at most once a
day per listing: the de-duplication key is a short-lived cache entry built
from the user id (or a hash of IP + user agent for guests). Nothing that
identifies the viewer is written to the database. The lister's own views,
and staff views, are never counted.
"""

import datetime
import hashlib

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import Count, F, Q, Sum
from django.utils import timezone

from accounts.middleware import get_client_ip

from .models import Property, PropertyDailyViews, PropertyEnquiry, SiteVisit

WINDOW_DAYS = 30
DEDUP_SECONDS = 24 * 60 * 60


def _viewer_key(request):
    user = getattr(request, "user", None)
    if user is not None and user.is_authenticated:
        return f"u{user.pk}"
    raw = f"{get_client_ip(request)}|{request.META.get('HTTP_USER_AGENT', '')[:200]}"
    return "a" + hashlib.sha256(raw.encode()).hexdigest()[:20]


def record_view(request, prop):
    """Count one view of ``prop`` for today, at most once per viewer."""
    user = getattr(request, "user", None)
    if user is not None and user.is_authenticated and (user.pk == prop.owner_id or user.is_staff):
        return False
    today = timezone.localdate()
    key = f"pv:{prop.pk}:{today.isoformat()}:{_viewer_key(request)}"
    if not cache.add(key, 1, DEDUP_SECONDS):
        return False
    updated = PropertyDailyViews.objects.filter(property=prop, date=today).update(views=F("views") + 1)
    if not updated:
        try:
            with transaction.atomic():
                PropertyDailyViews.objects.create(property=prop, date=today, views=1)
        except IntegrityError:  # another request created today's row first
            PropertyDailyViews.objects.filter(property=prop, date=today).update(views=F("views") + 1)
    return True


def completeness(prop, gallery_count):
    """A simple listing-quality checklist: what would make this listing clearer."""
    checks = [
        ("photo", bool(prop.image) or gallery_count > 0, "Add a cover photo"),
        ("photos", gallery_count >= 3, "Add at least 3 more photos"),
        ("description", len((prop.description or "").strip()) >= 120, "Write a fuller description (120+ characters)"),
        ("map", prop.latitude is not None and prop.longitude is not None, "Add a map pin so buyers can see the area"),
        ("amenities", len(prop.amenities or []) >= 3, "List at least 3 amenities"),
        ("locality", bool((prop.locality or "").strip()), "Add the locality / neighbourhood"),
        ("verification", prop.verification_status not in ("not_requested", "rejected"), "Ask for legal verification"),
    ]
    done = sum(1 for _, ok, _ in checks if ok)
    return {
        "score": round(100 * done / len(checks)),
        "tips": [{"key": k, "label": label} for k, ok, label in checks if not ok],
    }


def build_insights(user):
    """Insights for every listing ``user`` owns."""
    from dashboard.models import SavedProperty  # avoid an import cycle at load time

    today = timezone.localdate()
    since = today - datetime.timedelta(days=WINDOW_DAYS - 1)
    props = list(
        Property.objects.filter(owner=user)
        .annotate(gallery_count=Count("gallery", filter=Q(gallery__kind="photo"), distinct=True))
        .order_by("-created_at")
    )
    ids = [p.pk for p in props]

    views_total = dict(
        PropertyDailyViews.objects.filter(property_id__in=ids).values_list("property_id").annotate(n=Sum("views"))
    )
    views_30 = dict(
        PropertyDailyViews.objects.filter(property_id__in=ids, date__gte=since)
        .values_list("property_id").annotate(n=Sum("views"))
    )
    daily = dict(
        PropertyDailyViews.objects.filter(property_id__in=ids, date__gte=since)
        .values_list("date").annotate(n=Sum("views"))
    )
    saves = dict(
        SavedProperty.objects.filter(property_id__in=ids).values_list("property_id").annotate(n=Count("id"))
    )
    enq = {
        row["property_id"]: row
        for row in PropertyEnquiry.objects.filter(property_id__in=ids)
        .values("property_id")
        .annotate(total=Count("id"), new=Count("id", filter=Q(status="new")))
    }
    visits = {
        row["property_id"]: row
        for row in SiteVisit.objects.filter(property_id__in=ids)
        .values("property_id")
        .annotate(
            requested=Count("id", filter=Q(status="requested")),
            upcoming=Count("id", filter=Q(status="confirmed", preferred_date__gte=today)),
            completed=Count("id", filter=Q(status="completed")),
        )
    }

    listings = []
    for p in props:
        e = enq.get(p.pk, {})
        v = visits.get(p.pk, {})
        listings.append({
            "id": p.pk,
            "title": p.title,
            "city": p.city,
            "locality": p.locality,
            "purpose": p.purpose,
            "price": str(p.price),
            "status": p.status,
            "verification_status": p.verification_status,
            "is_verified": p.is_verified,
            "created_at": p.created_at,
            "views_total": views_total.get(p.pk, 0),
            "views_30d": views_30.get(p.pk, 0),
            "saves": saves.get(p.pk, 0),
            "enquiries": e.get("total", 0),
            "new_enquiries": e.get("new", 0),
            "visits_requested": v.get("requested", 0),
            "visits_upcoming": v.get("upcoming", 0),
            "visits_completed": v.get("completed", 0),
            "completeness": completeness(p, p.gallery_count),
        })

    return {
        "window_days": WINDOW_DAYS,
        "totals": {
            "listings": len(listings),
            "views_30d": sum(x["views_30d"] for x in listings),
            "saves": sum(x["saves"] for x in listings),
            "enquiries": sum(x["enquiries"] for x in listings),
            "new_enquiries": sum(x["new_enquiries"] for x in listings),
            "visits_requested": sum(x["visits_requested"] for x in listings),
            "visits_upcoming": sum(x["visits_upcoming"] for x in listings),
        },
        "daily": [
            {"date": (since + datetime.timedelta(days=i)).isoformat(),
             "views": daily.get(since + datetime.timedelta(days=i), 0)}
            for i in range(WINDOW_DAYS)
        ],
        "listings": listings,
    }
