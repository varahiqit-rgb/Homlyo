"""Account verification: e-mail OTP + phone (SMS or WhatsApp) OTP.

Which proofs a new account needs is set by
``settings.REGISTRATION_REQUIRE_PHONE_VERIFICATION``:

* False (default, no real SMS/WhatsApp provider yet): the e-mail OTP alone
  completes registration - step 2 below makes the account verified and
  step 3 is skipped. The mobile number is still stored but stays
  ``phone_verified=False``.
* True: the full flow below.

Registration flow (both proofs required):

    1. POST /register/            -> account created unverified, e-mail OTP sent
    2. POST /verify-otp/          -> e-mail confirmed; the SMS OTP is sent now
                                     (not before: every SMS then costs an
                                     attacker a real inbox - SMS-pumping guard)
    3. POST /verify-phone-otp/    -> phone confirmed; account becomes verified
                                     (is_verified=True) and can sign in

The phone code travels by SMS (default) or WhatsApp - the user's choice
(``accounts/otp_channels.py``). Generating and checking the code is the same
for both; only delivery differs. The same sender also issues mobile sign-in
codes (purpose ``phone_login``) for already-verified numbers.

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
from .otp_channels import (
    CHANNEL_SMS,
    ChannelDeliveryFailed,
    ChannelUnavailable,
    get_channel,
)
from .phone import PhoneValidationError, mask_phone, normalize_phone

logger = logging.getLogger("homlyo")


class PhoneVerificationError(Exception):
    """User-facing failure while issuing a phone code.

    ``code`` is a stable machine string for the frontend:
    sms_unavailable | sms_country_unsupported | sms_daily_limit |
    sms_delivery_failed | whatsapp_unavailable | whatsapp_country_unsupported |
    whatsapp_daily_limit | whatsapp_delivery_failed | cooldown | invalid_phone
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
    """Phone codes in the last 24 h. Every phone purpose and channel counts,
    so switching between SMS and WhatsApp (or verification and sign-in)
    cannot raise the per-number / per-user caps."""
    since = timezone.now() - timedelta(days=1)
    return OTPVerification.objects.filter(
        purpose__in=OTPVerification.PHONE_PURPOSES, created_at__gte=since, **filters
    ).count()


UNAVAILABLE_MESSAGES = {
    "sms": "SMS verification is not available yet. Please try again later "
           "or contact support.",
    "whatsapp": "WhatsApp verification is not available yet. Please use SMS "
                "instead, or try again later.",
}


def channel_unavailable_error(channel):
    return PhoneVerificationError(
        f"{channel.name}_unavailable", UNAVAILABLE_MESSAGES[channel.name], status=503,
    )


def send_phone_otp(user, phone_e164, *, channel=CHANNEL_SMS,
                   purpose=OTPVerification.PURPOSE_PHONE):
    """Issue a phone OTP for ``user`` targeting ``phone_e164`` and deliver it
    by ``channel`` ("sms" | "whatsapp").

    Raises :class:`PhoneVerificationError`; never reports success when the
    message could not be handed to a provider.
    """
    channel = get_channel(channel)
    prefix = channel.name
    if not channel.available:
        raise channel_unavailable_error(channel)

    try:
        region = normalize_phone(phone_e164).region
    except PhoneValidationError:
        # e.g. a pre-E.164 number kept verbatim by migration 0006.
        raise PhoneVerificationError(
            "invalid_phone",
            "The mobile number on this account is not a valid mobile number. "
            "Sign in and update it from your profile, or contact support.",
        )
    # One destination policy for phone codes (SMS_ALLOWED/BLOCKED_COUNTRIES).
    if not sms_country_allowed(region):
        raise PhoneVerificationError(
            f"{prefix}_country_unsupported",
            f"{channel.label} verification is not available for this country yet.",
        )

    if _daily_count(target_phone=phone_e164) >= settings.SMS_MAX_PER_NUMBER_PER_DAY or \
            _daily_count(user=user) >= settings.SMS_MAX_PER_USER_PER_DAY:
        raise PhoneVerificationError(
            f"{prefix}_daily_limit",
            "Too many verification codes were requested for this number today. "
            "Please try again tomorrow.",
            status=429,
        )

    try:
        code = issue_otp(
            user, purpose=purpose, target_phone=phone_e164, channel=channel.name,
        )
    except OTPCooldownError as exc:
        raise PhoneVerificationError(
            "cooldown",
            "A code was sent recently. Please wait before requesting another.",
            retry_after=exc.seconds_remaining, status=429,
        )

    try:
        result = channel.deliver(phone_e164, code, expiry_minutes=otp_expiry_minutes())
    except (ChannelUnavailable, ChannelDeliveryFailed) as exc:
        # Burn the code so it cannot be used and does not block a retry.
        OTPVerification.objects.filter(
            user=user, purpose=purpose, is_verified=False,
        ).update(is_verified=True, consumed_at=timezone.now())
        logger.error("%s send failed to=%s: %s", prefix, mask_phone(phone_e164), exc)
        raise PhoneVerificationError(
            f"{prefix}_delivery_failed",
            "We could not send the SMS right now. Please try again in a few minutes."
            if prefix == "sms" else
            "We could not send the WhatsApp message right now. "
            "Please try again in a few minutes, or use SMS instead.",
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


def phone_verification_required():
    """Whether registration needs the phone OTP as well as the e-mail OTP
    (settings.REGISTRATION_REQUIRE_PHONE_VERIFICATION, off by default)."""
    return bool(getattr(settings, "REGISTRATION_REQUIRE_PHONE_VERIFICATION", False))


def refresh_account_verification(user):
    """Grant the account-level ``is_verified`` once the required proofs exist:
    the e-mail OTP, plus the phone OTP only when
    ``phone_verification_required()``.

    Only ``is_verified`` is set here - ``phone_verified`` is never touched, so
    a number that was not proven by a code stays unverified.

    Never revokes it: accounts verified before phone OTP existed stay usable
    (see the User model). Returns True when the account just became verified.
    """
    if user.is_verified or not user.email_verified:
        return False
    if phone_verification_required() and not user.phone_verified:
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
