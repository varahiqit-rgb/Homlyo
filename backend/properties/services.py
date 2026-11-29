"""Property Marketplace posting entitlement rules.

Every user gets ``FREE_LIMIT`` free property listings. Beyond that, posting
another property requires an active membership whose plan covers the
Property Marketplace service (``memberships.models.MembershipPlan.covers_marketplace``).

Business rule (documented per the product spec): a deleted property is a
hard delete (see ``Property`` - no soft-delete field exists), so it simply
stops being counted. No separate "released slot" bookkeeping is needed.

This is the single source of truth for the limit - it is enforced here, in
the backend, and nowhere else. The frontend may show a courtesy counter but
can never be trusted to enforce it.
"""

from dataclasses import dataclass

from .models import Property

FREE_LIMIT = 5


@dataclass(frozen=True)
class EntitlementResult:
    allowed: bool
    reason: str = ""
    free_used: int = 0
    free_remaining: int = 0
    free_limit: int = FREE_LIMIT
    has_marketplace_membership: bool = False


class PropertyPostingEntitlementService:
    """Reusable helper for the Property Marketplace posting limit."""

    FREE_LIMIT = FREE_LIMIT

    @staticmethod
    def count_listings(user) -> int:
        if not user or not getattr(user, "is_authenticated", False):
            return 0
        return Property.objects.filter(owner=user).count()

    @classmethod
    def remaining_free(cls, user) -> int:
        return max(cls.FREE_LIMIT - cls.count_listings(user), 0)

    @staticmethod
    def has_marketplace_membership(user) -> bool:
        if not user or not getattr(user, "is_authenticated", False):
            return False
        # Local import: keeps `properties` from hard-depending on the
        # `memberships` app at import time (mirrors the `security`<->`payments`
        # lazy-import pattern already used elsewhere in the backend).
        from memberships.services import has_marketplace_membership

        return has_marketplace_membership(user)

    @classmethod
    def evaluate(cls, user) -> EntitlementResult:
        used = cls.count_listings(user)
        remaining = max(cls.FREE_LIMIT - used, 0)
        has_membership = cls.has_marketplace_membership(user)

        if used < cls.FREE_LIMIT:
            return EntitlementResult(
                allowed=True, free_used=used, free_remaining=remaining,
                has_marketplace_membership=has_membership,
            )
        if has_membership:
            return EntitlementResult(
                allowed=True, free_used=used, free_remaining=0,
                has_marketplace_membership=True,
            )
        return EntitlementResult(
            allowed=False,
            reason=(
                "Your free listing limit has been reached. Choose a "
                "membership plan to continue posting properties."
            ),
            free_used=used, free_remaining=0, has_marketplace_membership=False,
        )

    @classmethod
    def can_post(cls, user) -> bool:
        return cls.evaluate(user).allowed
