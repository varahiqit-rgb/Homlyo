"""Access control for the Admin Dashboard API.

Only ``User.can_access_admin_panel`` grants access:

    is_active AND is_verified AND (is_superuser OR role == "admin")

Django ``is_staff`` alone does NOT qualify (unlike ``accounts.permissions.
IsAdminRole``, which is left unchanged for the rest of the application).
The check always runs against the user row that SimpleJWT loaded from the
database for this request - a role sent by the client is never consulted.
"""

from rest_framework.permissions import BasePermission


def is_platform_admin(user):
    return bool(
        user
        and getattr(user, "is_authenticated", False)
        and getattr(user, "can_access_admin_panel", False)
    )


class IsPlatformAdmin(BasePermission):
    message = "Administrator access is required."

    def has_permission(self, request, view):
        return is_platform_admin(request.user)


class IsSuperuser(BasePermission):
    """Used for the few actions reserved to superusers (granting/removing
    the admin role, changing another administrator)."""

    message = "Only a superuser can perform this action."

    def has_permission(self, request, view):
        user = request.user
        return bool(is_platform_admin(user) and user.is_superuser)
