"""Audited, transaction-safe account management for the Admin Dashboard.

Rules
-----
* Any platform admin may set ``role`` to user / legal_expert /
  security_executive and (de)activate ordinary accounts.
* Only a superuser may grant the ``admin`` role, remove it, or deactivate an
  administrator / superuser account.
* Nobody may change their own role or deactivate themselves.
* At least one account able to use the Admin Dashboard must always remain.
  ``is_superuser`` / ``is_staff`` are never editable through the API.

Concurrency
-----------
Two admins demoting each other at the same moment must not leave zero
admins. Each change therefore runs in one transaction that

1. takes a write lock up front: on PostgreSQL / MySQL every admin-capable
   row is locked with ``SELECT ... FOR UPDATE`` in primary-key order (a
   fixed order, so concurrent changes queue instead of deadlocking); on
   SQLite, which ignores FOR UPDATE, a no-op UPDATE acquires the database
   write lock before anything is read, which serialises the writers;
2. re-reads the ACTING admin under that lock and refuses if they are no
   longer allowed (e.g. a concurrent request just demoted them);
3. re-counts the remaining admins under the same lock before committing.

The second of two racing requests therefore sees the first one's result.
"""

from django.db import connection, transaction
from django.db.models import F, Q

from accounts.models import User
from accounts.security import log_security_event, revoke_all_refresh_tokens

# Roles a non-superuser admin may assign.
ADMIN_ASSIGNABLE_ROLES = {User.ROLE_USER, User.ROLE_LEGAL, User.ROLE_SECURITY}
VALID_ROLES = {choice for choice, _ in User.ROLE_CHOICES}


class AdminActionError(Exception):
    """Refused change. ``status`` is the HTTP status the view returns."""

    def __init__(self, message, status=400, code="invalid"):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code


def admin_panel_q():
    """Accounts that can use the Admin Dashboard (mirrors
    ``User.can_access_admin_panel``)."""
    return Q(is_active=True, is_verified=True) & (Q(is_superuser=True) | Q(role=User.ROLE_ADMIN))


def _is_admin_level(user):
    """Holds admin power (whether or not currently active/verified)."""
    return bool(user.is_superuser or user.role == User.ROLE_ADMIN)


def _lock(actor_id, target_id):
    if connection.vendor == "sqlite":
        # Acquire SQLite's RESERVED (write) lock before any read in this
        # transaction; a concurrent writer waits here until we commit.
        User.objects.filter(pk=actor_id).update(role=F("role"))
    else:
        list(
            User.objects.select_for_update()
            .filter(admin_panel_q() | Q(pk__in=[actor_id, target_id]))
            .order_by("pk")
            .values_list("pk", flat=True)
        )


def update_user_access(actor, target_id, *, role=None, is_active=None, request=None):
    """Apply a role and/or active-state change. Returns ``(target, changes)``.

    ``changes`` maps field -> (old, new); empty when nothing changed.
    Raises ``AdminActionError`` for refused changes (also audit-logged).
    """

    def refuse(message, status=403, code="forbidden", **extra):
        log_security_event(
            "admin_user_update", request=request, user=actor, outcome="denied",
            target_user_id=target_id, reason=code, **extra,
        )
        raise AdminActionError(message, status=status, code=code)

    if role is not None and role not in VALID_ROLES:
        raise AdminActionError("Select a valid role.", status=400, code="invalid_role")

    revoke_tokens = False
    with transaction.atomic():
        _lock(actor.pk, target_id)

        # (2) the acting admin, re-read under the lock
        fresh_actor = User.objects.filter(pk=actor.pk).first()
        if fresh_actor is None or not fresh_actor.can_access_admin_panel:
            refuse("Administrator access is required.", code="actor_not_admin")

        target = User.objects.filter(pk=target_id).first()
        if target is None:
            raise AdminActionError("User not found.", status=404, code="not_found")

        if target.pk == fresh_actor.pk:
            refuse("You cannot change your own role or account status.", code="self_change")

        changes = {}
        had_panel_access = target.can_access_admin_panel

        if role is not None and role != target.role:
            touches_admin = role == User.ROLE_ADMIN or target.role == User.ROLE_ADMIN
            if touches_admin and not fresh_actor.is_superuser:
                refuse(
                    "Only a superuser can grant or remove the admin role.",
                    code="superuser_required", requested_role=role,
                )
            if role not in ADMIN_ASSIGNABLE_ROLES and not fresh_actor.is_superuser:
                refuse("Only a superuser can assign this role.", code="superuser_required")
            if target.is_superuser and not fresh_actor.is_superuser:
                refuse("Only a superuser can change a superuser account.", code="superuser_required")
            changes["role"] = (target.role, role)
            target.role = role

        if is_active is not None and bool(is_active) != target.is_active:
            if _is_admin_level(target) and not fresh_actor.is_superuser:
                refuse(
                    "Only a superuser can deactivate or reactivate an administrator.",
                    code="superuser_required",
                )
            changes["is_active"] = (target.is_active, bool(is_active))
            target.is_active = bool(is_active)
            revoke_tokens = not target.is_active

        if not changes:
            return target, {}

        # (3) last-admin guard, counted under the lock
        if had_panel_access and not target.can_access_admin_panel:
            remaining = User.objects.filter(admin_panel_q()).exclude(pk=target.pk).count()
            if remaining < 1:
                refuse(
                    "At least one active administrator must remain.",
                    status=409, code="last_admin",
                )

        target.save(update_fields=list(changes.keys()))

        if revoke_tokens:
            # Access tokens stop working at once (SimpleJWT rejects inactive
            # users); also blacklist refresh tokens so nothing can be renewed.
            transaction.on_commit(lambda: revoke_all_refresh_tokens(target))

    log_security_event(
        "admin_user_update", request=request, user=actor, outcome="ok",
        target_user_id=target.pk,
        **{f"{k}_from": v[0] for k, v in changes.items()},
        **{f"{k}_to": v[1] for k, v in changes.items()},
    )
    return target, changes
