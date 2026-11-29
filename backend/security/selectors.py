"""Shared read helpers for "is this property protected?".

The tested payment pipeline activates a ``SecurityOrder`` (status="active",
payment_status="paid") when a payment is captured. A parallel
``dashboard.PropertySecurity`` row may also exist for a property. Both are
treated as "protected" so every module agrees on the answer.
"""
from django.db.models import Q
from django.utils import timezone

from .models import SecurityOrder


def _not_lapsed():
    """Coverage whose end date has not passed. The `expire_subscriptions`
    command flips such orders to "expired"; this filter keeps the answer
    correct even if that job has not run yet."""
    return Q(end_date__isnull=True) | Q(end_date__gte=timezone.localdate())


def active_order_property_ids(user, property_ids=None):
    """property_ids with an active, paid, unexpired SecurityOrder for this user."""
    qs = SecurityOrder.objects.filter(
        _not_lapsed(), user=user, status="active", payment_status="paid"
    )
    if property_ids is not None:
        qs = qs.filter(property_id__in=list(property_ids))
    return set(qs.values_list("property_id", flat=True))


def protected_property_ids(user, property_ids=None):
    """Union of active paid orders and active PropertySecurity rows."""
    ids = active_order_property_ids(user, property_ids)
    try:
        from dashboard.models import PropertySecurity

        ps = PropertySecurity.objects.filter(user=user, status="active").filter(
            Q(end_date__isnull=True) | Q(end_date__gte=timezone.localdate())
        )
        if property_ids is not None:
            ps = ps.filter(property_id__in=list(property_ids))
        ids |= set(ps.values_list("property_id", flat=True))
    except Exception:  # pragma: no cover - dashboard app optional
        pass
    return ids


