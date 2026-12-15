from zoneinfo import available_timezones

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import User
from .otp_channels import CHANNEL_SMS, PHONE_CHANNELS
from .phone import PhoneValidationError, normalize_phone


def phone_channel_field():
    """"sms" (default - what older clients get) or "whatsapp"."""
    return serializers.ChoiceField(
        choices=PHONE_CHANNELS, required=False, default=CHANNEL_SMS,
    )


def validate_international_mobile(raw, country):
    """Serializer-friendly wrapper around accounts.phone.normalize_phone.

    Returns the NormalizedPhone. Also refuses countries the SMS policy does
    not cover, because such an account could never finish verification.
    """
    from .verification import sms_country_allowed

    try:
        normalized = normalize_phone(raw, country)
    except PhoneValidationError as exc:
        raise serializers.ValidationError({"mobile": [str(exc)]})
    if not sms_country_allowed(normalized.region):
        raise serializers.ValidationError(
            {"mobile": ["SMS verification is not available for this country yet."]}
        )
    return normalized


class PhoneFieldsMixin(serializers.Serializer):
    """``mobile`` in E.164 or national form + optional ISO ``country``.

    Older clients sent only a 10-digit Indian number; with no country the
    number is read as Indian (+91), so they keep working.
    """

    mobile = serializers.CharField(max_length=32)
    country = serializers.CharField(max_length=2, required=False, allow_blank=True)

    def _normalize_phone_attrs(self, attrs):
        normalized = validate_international_mobile(attrs["mobile"], attrs.get("country"))
        attrs["mobile"] = normalized.e164
        attrs["country"] = normalized.region
        return attrs


def _run_password_validators(password, user=None):
    try:
        validate_password(password, user=user)
    except DjangoValidationError as exc:
        raise serializers.ValidationError(list(exc.messages))


# ============================================================
# REGISTER
# ============================================================

class RegisterSerializer(PhoneFieldsMixin, serializers.Serializer):
    """Validates *shape* only.

    Uniqueness is deliberately NOT surfaced here - the view returns a
    neutral response either way to prevent account enumeration.
    ``mobile`` is returned normalised to E.164 and ``country`` to the
    number's ISO region.
    """

    name = serializers.CharField(max_length=150, trim_whitespace=True)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate_name(self, value):
        value = value.strip()
        if len(value) < 2:
            raise serializers.ValidationError("Please enter your full name.")
        return value

    def validate_email(self, value):
        return value.strip().lower()

    def validate(self, attrs):
        attrs = self._normalize_phone_attrs(attrs)
        _run_password_validators(
            attrs["password"],
            user=User(
                username=attrs["email"],
                email=attrs["email"],
                name=attrs["name"],
            ),
        )
        return attrs


# ============================================================
# OTP
# ============================================================

class VerifyOTPSerializer(serializers.Serializer):
    email = serializers.EmailField()
    otp = serializers.RegexField(r"^[0-9]{4,8}$")
    # E-mail step only: how to deliver the phone code that follows it.
    phone_channel = phone_channel_field()

    def validate_email(self, value):
        return value.strip().lower()


class ResendOTPSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value.strip().lower()


# Phone step of registration - same shapes as the e-mail step.
VerifyPhoneOTPSerializer = VerifyOTPSerializer


class ResendPhoneOTPSerializer(ResendOTPSerializer):
    channel = phone_channel_field()


# ============================================================
# PHONE VERIFY / CHANGE  (signed-in users)
# ============================================================

class PhoneChangeRequestSerializer(PhoneFieldsMixin, serializers.Serializer):
    """Verify the current number, or move the account to a new one.

    Changing to a *different* number needs the current password (same rule
    as changing the sign-in e-mail).
    """

    password = serializers.CharField(
        write_only=True, required=False, allow_blank=True, style={"input_type": "password"},
    )

    def validate(self, attrs):
        attrs = self._normalize_phone_attrs(attrs)
        user = self.context["request"].user
        if attrs["mobile"] != user.mobile:
            if not user.check_password(attrs.get("password") or ""):
                raise serializers.ValidationError(
                    {"password": ["Enter your current password to change your number."]}
                )
            if User.objects.filter(mobile=attrs["mobile"]).exclude(pk=user.pk).exists():
                raise serializers.ValidationError(
                    {"mobile": ["This mobile number is already in use."]}
                )
        elif user.phone_verified:
            raise serializers.ValidationError(
                {"mobile": ["This number is already verified on your account."]}
            )
        return attrs


class PhoneConfirmSerializer(serializers.Serializer):
    otp = serializers.RegexField(r"^[0-9]{4,8}$")


# ============================================================
# LOGIN
# ============================================================

class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate_email(self, value):
        return value.strip().lower()


# ============================================================
# MOBILE SIGN-IN (one-time code by SMS or WhatsApp)
# ============================================================

class MobileLoginRequestSerializer(PhoneFieldsMixin, serializers.Serializer):
    channel = phone_channel_field()

    def validate(self, attrs):
        return self._normalize_phone_attrs(attrs)


class MobileLoginVerifySerializer(PhoneFieldsMixin, serializers.Serializer):
    otp = serializers.RegexField(r"^[0-9]{4,8}$")

    def validate(self, attrs):
        return self._normalize_phone_attrs(attrs)


# ============================================================
# LOGOUT
# ============================================================

class LogoutSerializer(serializers.Serializer):
    refresh = serializers.CharField()


# ============================================================
# PASSWORD RESET
# ============================================================

class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value.strip().lower()


class PasswordResetVerifyOTPSerializer(serializers.Serializer):
    email = serializers.EmailField()
    otp = serializers.RegexField(r"^[0-9]{4,8}$", error_messages={
        "invalid": "Enter the 6-digit code from the email.",
    })

    def validate_email(self, value):
        return value.strip().lower()


class PasswordResetConfirmSerializer(serializers.Serializer):
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True, style={"input_type": "password"})
    confirm_password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate(self, attrs):
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        _run_password_validators(attrs["new_password"])
        return attrs


# ============================================================
# CURRENT USER (safe projection)
# ============================================================

class MeSerializer(serializers.ModelSerializer):
    is_privileged = serializers.BooleanField(read_only=True)
    capabilities = serializers.SerializerMethodField()
    # Admin Dashboard visibility (active + verified + superuser/role admin).
    # Kept outside `capabilities` so that object's contract is unchanged.
    can_access_admin_panel = serializers.BooleanField(read_only=True)

    class Meta:
        model = User
        fields = [
            "id", "name", "email", "mobile", "phone_country", "role", "is_verified",
            "email_verified", "phone_verified", "timezone",
            "is_privileged", "capabilities", "can_access_admin_panel",
        ]
        read_only_fields = fields

    def get_capabilities(self, obj):
        return obj.capabilities()


_TIMEZONES = None


def validate_timezone_name(value):
    """'' (= use the browser's zone) or an IANA zone such as 'Asia/Kolkata'."""
    global _TIMEZONES
    value = (value or "").strip()
    if not value:
        return ""
    if _TIMEZONES is None:
        _TIMEZONES = available_timezones()
    if value not in _TIMEZONES:
        raise serializers.ValidationError("Select a valid time zone.")
    return value


# ============================================================
# E-MAIL CHANGE  (verified by an OTP sent to the NEW address)
# ============================================================

class EmailChangeRequestSerializer(serializers.Serializer):
    new_email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, style={"input_type": "password"})

    def validate_new_email(self, value):
        return value.strip().lower()

    def validate(self, attrs):
        user = self.context["request"].user
        if not user.check_password(attrs["password"]):
            raise serializers.ValidationError({"password": "Current password is incorrect."})
        if attrs["new_email"] == (user.email or "").lower():
            raise serializers.ValidationError(
                {"new_email": "This is already your email address."}
            )
        return attrs


class EmailChangeConfirmSerializer(serializers.Serializer):
    otp = serializers.RegexField(r"^[0-9]{4,8}$")
