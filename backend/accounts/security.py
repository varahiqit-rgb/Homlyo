"""Shared security helpers: audit logging, value masking, client context."""

import logging

logger = logging.getLogger("homlyo.security")


def mask_email(email):
    """t***@example.com - safe to write to logs."""
    if not email or "@" not in email:
        return "<redacted>"
    local, _, domain = email.partition("@")
    if len(local) <= 1:
        masked_local = "*"
    else:
        masked_local = local[0] + "*" * (len(local) - 1)
    return f"{masked_local}@{domain}"


def request_context(request):
    if request is None:
        return {"ip": "-", "request_id": "-", "user_agent": "-"}
    return {
        "ip": getattr(request, "client_ip", "") or request.META.get("REMOTE_ADDR", "-"),
        "request_id": getattr(request, "id", "-"),
        "user_agent": (request.META.get("HTTP_USER_AGENT", "-") or "-")[:200],
    }


def log_security_event(event, request=None, user=None, outcome="ok", **extra):
    """Emit a single structured security-audit line.

    NEVER pass passwords, OTP values, tokens, signatures or payment
    secrets into this function.
    """
    ctx = request_context(request)
    parts = [
        f"event={event}",
        f"outcome={outcome}",
        f"ip={ctx['ip']}",
        f"request_id={ctx['request_id']}",
    ]
    if user is not None and getattr(user, "is_authenticated", False):
        parts.append(f"user_id={user.pk}")
        parts.append(f"role={getattr(user, 'role', '-')}")
    for key, value in extra.items():
        parts.append(f"{key}={value}")
    parts.append(f'user_agent="{ctx["user_agent"]}"')

    level = logging.WARNING if outcome in ("fail", "denied", "locked", "error") else logging.INFO
    logger.log(level, " ".join(parts))


def revoke_all_refresh_tokens(user):
    """Best-effort blacklist of every outstanding refresh token for a user.

    Shared by password reset (accounts) and password change (dashboard).
    """
    try:
        from rest_framework_simplejwt.token_blacklist.models import (
            BlacklistedToken,
            OutstandingToken,
        )

        for token in OutstandingToken.objects.filter(user=user):
            BlacklistedToken.objects.get_or_create(token=token)
    except Exception:  # pragma: no cover - defensive
        logging.getLogger("homlyo").exception(
            "failed to revoke refresh tokens for user_id=%s", user.pk
        )


def format_for_user(dt, user):
    """'2026-11-03 16:45 IST (Asia/Kolkata)' in the user's chosen zone, or
    UTC when none is set. Timestamps are stored in UTC; this is display only."""
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    tz_name = (getattr(user, "timezone", "") or "").strip()
    if tz_name:
        try:
            local = dt.astimezone(ZoneInfo(tz_name))
            return f"{local:%Y-%m-%d %H:%M} {local.tzname()} ({tz_name})"
        except ZoneInfoNotFoundError:
            pass
    return f"{dt.astimezone(ZoneInfo('UTC')):%Y-%m-%d %H:%M} UTC"
