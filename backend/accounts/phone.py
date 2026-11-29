"""International phone-number validation and E.164 normalisation.

Every phone number HOMLYO stores is in E.164 form (``+<country code><number>``,
at most 15 digits), so duplicate checks compare like with like regardless of
how the user typed it ("098765 43210", "+91 98765-43210" and "9876543210"
with country IN are all ``+919876543210``).

Validation uses Google's libphonenumber metadata (``phonenumbers`` package),
the same data the frontend uses through ``libphonenumber-js``. The backend is
authoritative: it uses the full metadata, the frontend only a lighter copy.
"""

from dataclasses import dataclass

import phonenumbers
from phonenumbers import NumberParseException, PhoneNumberType

# Used only when the caller sends a national number without a country, which
# keeps older clients (and the original India-only form) working.
DEFAULT_REGION = "IN"

# Numbers that can receive an SMS one-time code. Premium-rate, shared-cost,
# toll-free, pager, UAN and voicemail numbers are refused: they cannot verify
# an account and are the usual vehicle for SMS toll-fraud ("SMS pumping").
# FIXED_LINE_OR_MOBILE is needed for countries such as the US/Canada where the
# two ranges are indistinguishable.
SMS_CAPABLE_TYPES = frozenset({
    PhoneNumberType.MOBILE,
    PhoneNumberType.FIXED_LINE_OR_MOBILE,
    PhoneNumberType.PERSONAL_NUMBER,
})


class PhoneValidationError(ValueError):
    """Raised with a user-facing message when a number is not acceptable."""


@dataclass(frozen=True)
class NormalizedPhone:
    e164: str          # "+919876543210"
    region: str        # ISO 3166-1 alpha-2, e.g. "IN"
    country_code: int  # 91


def normalize_phone(raw, region=None, *, require_sms_capable=True):
    """Validate ``raw`` and return a :class:`NormalizedPhone`.

    ``raw`` may be E.164 ("+447700900123") or a national number, in which
    case ``region`` (ISO alpha-2, default India) says how to read it. A number
    that starts with "+" is always read as international - its own country
    code wins over ``region``.
    """
    value = (raw or "").strip()
    if not value:
        raise PhoneValidationError("Enter your mobile number.")
    if len(value) > 32:
        raise PhoneValidationError("Enter a valid mobile number.")

    region = (region or "").strip().upper() or DEFAULT_REGION
    if region not in phonenumbers.SUPPORTED_REGIONS:
        raise PhoneValidationError("Select a valid country.")

    # "00" is the international prefix in most of the world; treat it as "+".
    if value.startswith("00"):
        value = "+" + value[2:]

    try:
        parsed = phonenumbers.parse(value, None if value.startswith("+") else region)
    except NumberParseException:
        raise PhoneValidationError("Enter a valid mobile number.")

    if not phonenumbers.is_valid_number(parsed):
        raise PhoneValidationError(
            "This number is not valid for the selected country. "
            "Check the country code and number."
        )

    if require_sms_capable:
        if phonenumbers.number_type(parsed) not in SMS_CAPABLE_TYPES:
            raise PhoneValidationError(
                "Enter a mobile number that can receive SMS verification codes."
            )

    # Calling codes shared by several countries (+1, +44, +7...): keep the
    # country the user picked when the number is valid there, otherwise use
    # the region libphonenumber assigns to the number.
    if phonenumbers.is_valid_number_for_region(parsed, region):
        number_region = region
    else:
        number_region = phonenumbers.region_code_for_number(parsed) or region

    return NormalizedPhone(
        e164=phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164),
        region=number_region,
        country_code=parsed.country_code,
    )


def try_normalize_legacy(raw):
    """Best-effort normalisation of a number stored before E.164 was enforced.

    Returns the :class:`NormalizedPhone` or ``None`` when the stored value is
    not a valid number (such values are left untouched by the data migration
    rather than guessed at). Bare national numbers are read as Indian, which
    is what the original India-only registration form collected.
    """
    try:
        return normalize_phone(raw, DEFAULT_REGION, require_sms_capable=False)
    except PhoneValidationError:
        return None


def mask_phone(e164):
    """+91******3210 - safe for logs and UI hints."""
    value = (e164 or "").strip()
    if len(value) <= 6:
        return "<redacted>"
    keep_head = 3 if value.startswith("+") else 2
    return value[:keep_head] + "*" * (len(value) - keep_head - 4) + value[-4:]
