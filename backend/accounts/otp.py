"""Cryptographically-secure OTP + password-reset token helpers."""

import secrets
from datetime import timedelta

from django.conf import settings
from django.db.models import F
from django.utils import timezone
from django.utils.crypto import salted_hmac, constant_time_compare

from .models import OTPVerification, PasswordResetToken


# ----------------------------------------------------------------------
# low-level primitives
# ----------------------------------------------------------------------

def generate_numeric_code(length=None):
    length = length or getattr(settings, "OTP_LENGTH", 6)
    # secrets -> CSPRNG. Zero-padded, uniform across the whole range.
    upper = 10 ** length
    return f"{secrets.randbelow(upper):0{length}d}"


def hash_code(code, *, salt="homlyo.otp"):
    """Keyed hash of an OTP/token. Uses SECRET_KEY as the HMAC key."""
    return salted_hmac(salt, str(code), algorithm="sha256").hexdigest()


def _codes_match(raw, hashed, *, salt):
    return constant_time_compare(hash_code(raw, salt=salt), hashed or "")


# ----------------------------------------------------------------------
# OTP lifecycle
# ----------------------------------------------------------------------

class OTPCooldownError(Exception):
    def __init__(self, seconds_remaining):
        self.seconds_remaining = seconds_remaining
        super().__init__("OTP was requested too recently.")


def issue_otp(user, *, purpose=OTPVerification.PURPOSE_REGISTER, enforce_cooldown=True,
              target_email="", target_phone="", channel=OTPVerification.CHANNEL_EMAIL):
    """Create a fresh OTP for ``user``/``purpose`` and return the raw code.

    * Invalidates any previously active codes for the same purpose.
    * Enforces a resend cooldown.
    * ``target_email`` records the new address for an e-mail change.
    * ``target_phone`` records the E.164 number an SMS code was sent to.
    """
    now = timezone.now()
    cooldown = getattr(settings, "OTP_RESEND_COOLDOWN_SECONDS", 60)
    ttl = getattr(settings, "OTP_TTL_SECONDS", 300)

    if enforce_cooldown:
        last = (
            OTPVerification.objects.filter(user=user, purpose=purpose)
            .order_by("-created_at")
            .first()
        )
        if last and (now - last.created_at).total_seconds() < cooldown:
            remaining = int(cooldown - (now - last.created_at).total_seconds())
            raise OTPCooldownError(max(remaining, 1))

    # burn older active codes
    OTPVerification.objects.filter(
        user=user, purpose=purpose, is_verified=False
    ).update(is_verified=True, consumed_at=now)

    code = generate_numeric_code()
    OTPVerification.objects.create(
        user=user,
        purpose=purpose,
        code_hash=hash_code(code, salt=f"homlyo.otp.{purpose}"),
        expires_at=now + timedelta(seconds=ttl),
        target_email=target_email or "",
        target_phone=target_phone or "",
        channel=channel,
    )
    return code


def verify_otp(user, code, *, purpose=OTPVerification.PURPOSE_REGISTER, return_record=False):
    """Return ``(ok: bool, reason: str)``.

    ``reason`` is a stable machine string: ok | invalid | expired |
    too_many_attempts | not_found. With ``return_record=True`` the matched
    OTPVerification row is appended as a third element on success
    (``None`` otherwise).
    """
    result = _verify_otp(user, code, purpose=purpose)
    if return_record:
        return result
    return result[0], result[1]


def _verify_otp(user, code, *, purpose):
    max_attempts = getattr(settings, "OTP_MAX_ATTEMPTS", 5)

    record = (
        OTPVerification.objects.filter(user=user, purpose=purpose, is_verified=False)
        .order_by("-created_at")
        .first()
    )
    if record is None:
        return False, "not_found", None

    if record.is_expired():
        return False, "expired", None

    if record.attempts >= max_attempts:
        record.is_verified = True
        record.consumed_at = timezone.now()
        record.save(update_fields=["is_verified", "consumed_at"])
        return False, "too_many_attempts", None

    # Reserve this attempt atomically BEFORE comparing: a conditional UPDATE
    # means N parallel guesses can never get more than OTP_MAX_ATTEMPTS
    # comparisons between them (no read-modify-write race).
    reserved = OTPVerification.objects.filter(
        pk=record.pk, is_verified=False, attempts__lt=max_attempts,
    ).update(attempts=F("attempts") + 1)
    if not reserved:
        return False, "too_many_attempts", None
    record.refresh_from_db(fields=["attempts"])

    if not _codes_match(code, record.code_hash, salt=f"homlyo.otp.{purpose}"):
        remaining = max_attempts - record.attempts
        if remaining <= 0:
            record.is_verified = True
            record.consumed_at = timezone.now()
            record.save(update_fields=["is_verified", "consumed_at"])
            return False, "too_many_attempts", None
        return False, "invalid", None

    # Single use: only one concurrent request can flip is_verified.
    now = timezone.now()
    if not OTPVerification.objects.filter(pk=record.pk, is_verified=False).update(
        is_verified=True, consumed_at=now,
    ):
        return False, "invalid", None
    record.is_verified = True
    record.consumed_at = now
    return True, "ok", record


# ----------------------------------------------------------------------
# password reset tokens
# ----------------------------------------------------------------------

def issue_password_reset_token(user, *, ip=""):
    ttl = getattr(settings, "PASSWORD_RESET_TTL_SECONDS", 900)
    now = timezone.now()

    # one active token at a time
    PasswordResetToken.objects.filter(user=user, used_at__isnull=True).update(used_at=now)

    raw = secrets.token_urlsafe(48)
    PasswordResetToken.objects.create(
        user=user,
        token_hash=hash_code(raw, salt="homlyo.pwreset"),
        expires_at=now + timedelta(seconds=ttl),
        requested_ip=ip or "",
    )
    return raw


def consume_password_reset_token(raw_token):
    """Atomically mark the matching, still-valid token as used and return it,
    or return ``None``. Two concurrent requests with the same token cannot
    both succeed (conditional UPDATE on ``used_at IS NULL``)."""
    token_hash = hash_code(raw_token, salt="homlyo.pwreset")
    record = PasswordResetToken.objects.filter(token_hash=token_hash).first()
    if record is None or not record.is_valid():
        return None
    now = timezone.now()
    claimed = PasswordResetToken.objects.filter(pk=record.pk, used_at__isnull=True).update(
        used_at=now,
    )
    if not claimed:
        return None
    record.used_at = now
    return record
