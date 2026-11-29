"""Account verification: e-mail OTP + phone (SMS) OTP.

Registration flow (both proofs are required for new accounts):

    1. POST /register/            -> account created unverified, e-mail OTP sent
    2. POST /verify-otp/          -> e-mail confirmed; the SMS OTP is sent now
                                     (not before: every SMS then costs an
                                     attacker a real inbox - SMS-pumping guard)
    3. POST /verify-phone-otp/    -> phone confirmed; account becomes verified
                                     (is_verified=True) and can sign in

The two flags are stored independently (``email_verified`` /
``phone_verified``); :func:`refresh_account_verification` is the only place
that derives the account-level ``is_verified`` gate from them.
"""

import logging
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from emails import events as email_events

from .models import OTPVerification, User
from .otp import OTPCooldownError, issue_otp, verify_otp
from .phone import PhoneValidationError, mask_phone, normalize_phone
from .sms import SMSDeliveryError, SMSUnavailableError, get_sms_provider

logger = logging.getLogger("homlyo")


class PhoneVerificationError(Exception):
    """User-facing failure while issuing a phone code.

    ``code`` is a stable machine string for the frontend:
    sms_unavailable | sms_country_unsupported | sms_daily_limit |
    sms_delivery_failed | cooldown | invalid_phone
    """

    def __init__(self, code, message, *, retry_after=None, status=400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.retry_after = retry_after
        self.status = status


def otp_expiry_minutes():
    return max(1, getattr(settings, "OTP_TTL_SECONDS", 300) // 60)


# ----------------------------------------------------------------------
# country policy
# ----------------------------------------------------------------------

def sms_country_allowed(region):
    region = (region or "").upper()
    allowed = getattr(settings, "SMS_ALLOWED_COUNTRIES", []) or []
    blocked = getattr(settings, "SMS_BLOCKED_COUNTRIES", []) or []
    if region in blocked:
        return False
    return not allowed or region in allowed


# ----------------------------------------------------------------------
# issue + send a phone code
# ----------------------------------------------------------------------

def _daily_count(**filters):
    since = timezone.now() - timedelta(days=1)
    return OTPVerification.objects.filter(
        purpose=OTPVerification.PURPOSE_PHONE, created_at__gte=since, **filters
    ).count()


def send_phone_otp(user, phone_e164):
    """Issue a phone OTP for ``user`` targeting ``phone_e164`` and send it.

    Raises :class:`PhoneVerificationError`; never reports success when the
    message could not be handed to a provider.
    """
    provider = get_sms_provider()
    if not provider.available:
        raise PhoneVerificationError(
            "sms_unavailable",
            "SMS verification is not available yet. Please try again later "
            "or contact support.",
            status=503,
        )

    try:
        region = normalize_phone(phone_e164).region
    except PhoneValidationError:
        # e.g. a pre-E.164 number kept verbatim by migration 0006.
        raise PhoneVerificationError(
            "invalid_phone",
            "The mobile number on this account is not a valid mobile number. "
            "Sign in and update it from your profile, or contact support.",
        )
    if not sms_country_allowed(region):
        raise PhoneVerificationError(
            "sms_country_unsupported",
            "SMS verification is not available for this country yet.",
        )

    if _daily_count(target_phone=phone_e164) >= settings.SMS_MAX_PER_NUMBER_PER_DAY or \
            _daily_count(user=user) >= settings.SMS_MAX_PER_USER_PER_DAY:
        raise PhoneVerificationError(
            "sms_daily_limit",
            "Too many verification codes were requested for this number today. "
            "Please try again tomorrow.",
            status=429,
        )

    try:
        code = issue_otp(
            user, purpose=OTPVerification.PURPOSE_PHONE, target_phone=phone_e164,
            channel=OTPVerification.CHANNEL_SMS,
        )
    except OTPCooldownError as exc:
        raise PhoneVerificationError(
            "cooldown",
            "A code was sent recently. Please wait before requesting another.",
            retry_after=exc.seconds_remaining, status=429,
        )

    brand = settings.SMS.get("SENDER_NAME") or "HOMLYO"
    body = (
        f"{code} is your {brand} verification code. It expires in "
        f"{otp_expiry_minutes()} minutes. Do not share it with anyone."
    )
    try:
        result = provider.send_sms(phone_e164, body)
    except (SMSUnavailableError, SMSDeliveryError) as exc:
        # Burn the code so it cannot be used and does not block a retry.
        OTPVerification.objects.filter(
            user=user, purpose=OTPVerification.PURPOSE_PHONE, is_verified=False,
        ).update(is_verified=True, consumed_at=timezone.now())
        logger.error("sms send failed to=%s: %s", mask_phone(phone_e164), exc)
        raise PhoneVerificationError(
            "sms_delivery_failed",
            "We could not send the SMS right now. Please try again in a few minutes.",
            status=503,
        )
    return result


# ----------------------------------------------------------------------
# confirm a phone code
# ----------------------------------------------------------------------

def confirm_phone_otp(user, code):
    """Return ``(ok, reason)``. On success the code's target number becomes
    the account's verified number."""
    ok, reason, record = verify_otp(
        user, code, purpose=OTPVerification.PURPOSE_PHONE, return_record=True,
    )
    if not ok or record is None or not record.target_phone:
        return False, reason if not ok else "invalid"

    target = record.target_phone
    if User.objects.filter(mobile=target).exclude(pk=user.pk).exists():
        return False, "phone_in_use"

    now = timezone.now()
    try:
        with transaction.atomic():
            user.mobile = target
            user.phone_country = normalize_phone(target, require_sms_capable=False).region
            user.phone_verified = True
            user.phone_verified_at = now
            user.save(update_fields=[
                "mobile", "phone_country", "phone_verified", "phone_verified_at",
            ])
    except IntegrityError:
        return False, "phone_in_use"
    refresh_account_verification(user)
    return True, "ok"


def mark_email_verified(user):
    if not user.email_verified:
        user.email_verified = True
        user.email_verified_at = timezone.now()
        user.save(update_fields=["email_verified", "email_verified_at"])
    refresh_account_verification(user)


def refresh_account_verification(user):
    """Grant the account-level ``is_verified`` once both proofs exist.

    Never revokes it: accounts verified before phone OTP existed stay usable
    (see the User model). Returns True when the account just became verified.
    """
    if user.is_verified or not (user.email_verified and user.phone_verified):
        return False
    user.is_verified = True
    user.save(update_fields=["is_verified"])
    email_events.send_welcome_email(user)
    return True


def verification_state(user):
    return {
        "email_verified": bool(user.email_verified),
        "phone_verified": bool(user.phone_verified),
        "is_verified": bool(user.is_verified),
        "pending": user.pending_verifications if not user.is_verified else [],
        "phone_hint": mask_phone(user.mobile) if user.mobile else "",
    }
