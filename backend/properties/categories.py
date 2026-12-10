"""Property Marketplace categories - the single source of truth.

The homepage, navigation and Property Finder use these category keys. A
category is a server-side filter over existing listing fields, so no listing
stores a "category" of its own and one listing can appear in several
categories (a gated-community villa for sale is in "buy" and "gated").

    buy          purpose = sale            (any property type)
    rent         purpose = rent or lease (lease is no longer offered for new
                 listings; existing lease listings stay visible under Rent)
    lease        purpose = lease (kept so old links keep working)
    commercial   property_type in Property.COMMERCIAL_TYPES
    plots        property_type in Property.LAND_TYPES
    new_projects is_new_project = True
    gated        in_gated_community = True

Legacy "use" (personal use) listings are in no purpose category but still
appear in Commercial / Plots & Lands / New Projects / Gated Communities when
their type or flags match, and in the unfiltered marketplace as before.
"""

from django.db.models import Count, Q

from .models import Property

CATEGORIES = (
    {"key": "buy", "label": "Buy"},
    {"key": "rent", "label": "Rent"},
    {"key": "lease", "label": "Lease"},
    {"key": "commercial", "label": "Commercial"},
    {"key": "plots", "label": "Plots & Lands"},
    {"key": "new_projects", "label": "New Projects"},
    {"key": "gated", "label": "Gated Communities"},
)

CATEGORY_KEYS = tuple(c["key"] for c in CATEGORIES)

_FILTERS = {
    "buy": Q(purpose="sale"),
    "rent": Q(purpose__in=("rent", "lease")),
    "lease": Q(purpose="lease"),
    "commercial": Q(property_type__in=Property.COMMERCIAL_TYPES),
    "plots": Q(property_type__in=Property.LAND_TYPES),
    "new_projects": Q(is_new_project=True),
    "gated": Q(in_gated_community=True),
}


def category_q(key):
    """The Q filter for a category key, or None for an unknown key."""
    return _FILTERS.get(key)


def category_counts(qs=None):
    """{key: number of listings} for every category, in one query."""
    qs = Property.objects.filter(moderation_hold=False) if qs is None else qs
    totals = qs.aggregate(**{key: Count("id", filter=_FILTERS[key]) for key in CATEGORY_KEYS})
    return {key: totals.get(key) or 0 for key in CATEGORY_KEYS}
