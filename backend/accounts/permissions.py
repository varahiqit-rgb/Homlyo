"""Reusable DRF permission classes for role- and ownership-based access.

Role model (see ``accounts.models.User``):

* ``admin`` role, Django ``is_staff`` and superusers  -> full back-office access
* ``legal_expert``        -> property verification decisions + document review
* ``security_executive``  -> Secure Property assessment queue + decisions
* ``user``                -> own data only
"""

from rest_framework.permissions import BasePermission


def is_admin_user(user):
    return bool(
        user
        and user.is_authenticated
        and (user.is_superuser or user.is_staff or getattr(user, "role", "") == "admin")
    )


class IsAdminRole(BasePermission):
    """Superuser, Django staff, or an application 'admin' role."""

    message = "Administrator access is required."

    def has_permission(self, request, view):
        return is_admin_user(request.user)


class IsVerificationReviewer(BasePermission):
    """Admin or legal expert - may decide property verification."""

    message = "Legal verification access is required."

    def has_permission(self, request, view):
        user = request.user
        return bool(
            user and user.is_authenticated and getattr(user, "can_review_verification", False)
        )


class IsAssessmentManager(BasePermission):
    """Admin or security executive - may run the assessment queue."""

    message = "Security team access is required."

    def has_permission(self, request, view):
        user = request.user
        return bool(
            user and user.is_authenticated and getattr(user, "can_manage_assessments", False)
        )


class IsOwnerOrAdmin(BasePermission):
    """Object-level: only the owner (or an admin) may act on the object.

    The owner attribute defaults to ``owner`` but a view may override it
    via ``owner_field``.
    """

    message = "You do not have permission to access this resource."

    def has_object_permission(self, request, view, obj):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        if is_admin_user(user):
            return True

        owner_field = getattr(view, "owner_field", "owner")
        owner = getattr(obj, owner_field, None)
        if owner is None and hasattr(obj, "user"):
            owner = obj.user
        return owner == user
