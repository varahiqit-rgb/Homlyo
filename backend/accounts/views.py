# ============================================================
# HOMLYO ACCOUNTS API
#
# Security posture:
#   * every sensitive endpoint is rate limited (scoped throttles)
#   * responses never reveal whether an e-mail / account exists
#   * OTPs are CSPRNG generated, hashed at rest, attempt limited
#   * repeated failed logins lock the account for a cooldown window
#   * important events are written to the "homlyo.security" audit log
#   * emails are sent for every account/security event
# ============================================================

import logging

from django.conf import settings
from django.contrib.auth import authenticate
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from emails import events as email_events

from .models import LoginAttempt, OTPVerification, PasswordResetToken, User
from .otp import (
    OTPCooldownError,
    consume_password_reset_token,
    hash_code,
    issue_otp,
    issue_password_reset_token,
    verify_otp,
)
from .otp_channels import CHANNEL_SMS, channel_availability, get_channel
from .phone import mask_phone
from .security import (
    format_for_user,
    log_security_event,
    mask_email,
    revoke_all_refresh_tokens,
)
from .serializers import (
    EmailChangeConfirmSerializer,
    EmailChangeRequestSerializer,
    LoginSerializer,
    LogoutSerializer,
    MeSerializer,
    MobileLoginRequestSerializer,
    MobileLoginVerifySerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    PasswordResetVerifyOTPSerializer,
    PhoneChangeRequestSerializer,
    PhoneConfirmSerializer,
    RegisterSerializer,
    ResendOTPSerializer,
    ResendPhoneOTPSerializer,
    VerifyOTPSerializer,
    VerifyPhoneOTPSerializer,
)
from .sms import sms_is_simulated
from .throttles import (
    EmailChangeRateThrottle,
    LoginRateThrottle,
    OTPResendRateThrottle,
    OTPVerifyRateThrottle,
    PasswordResetRateThrottle,
    RegisterRateThrottle,
    SMSSendRateThrottle,
)
from .verification import (
    PhoneVerificationError,
    channel_unavailable_error,
    confirm_phone_otp,
    mark_email_verified,
    otp_expiry_minutes,
    refresh_account_verification,
    send_phone_otp,
    verification_state,
)

logger = logging.getLogger("homlyo")

GENERIC_OTP_ERROR = "The code is invalid or has expired. Please request a new one."
RESET_OTP_ERROR = (
    "That code is incorrect or has expired. Check the latest email from HOMLYO, "
    "or request a new code."
)
NEUTRAL_REGISTER_MSG = (
    "If the details are valid, a verification code has been sent to the email address."
)
NEUTRAL_RESET_MSG = (
    "If an account exists for that email address, we have sent a password reset code to it."
)


_otp_expiry_minutes = otp_expiry_minutes


def _phone_error_payload(exc):
    body = {"detail": exc.message, "code": exc.code}
    if exc.retry_after:
        body["retry_after"] = exc.retry_after
    return body


def _try_send_phone_otp(user, request, channel=CHANNEL_SMS):
    """Send the registration phone code by ``channel`` (SMS or WhatsApp);
    return the response fragment.

    The ``sms_*`` keys predate WhatsApp and mean "the phone code" whatever
    the channel; ``phone_channel`` says which one was used.

    Failure here never undoes the e-mail step - the user can request the
    code again (by either channel) from the verification screen.
    """
    try:
        send_phone_otp(user, user.mobile, channel=channel)
    except PhoneVerificationError as exc:
        log_security_event(
            "phone_otp_send", request=request, user=user, outcome="fail", reason=exc.code,
            phone=mask_phone(user.mobile), channel=channel,
        )
        return {"sms_sent": False, "sms_error": _phone_error_payload(exc),
                "phone_channel": channel}
    log_security_event("phone_otp_send", request=request, user=user,
                       phone=mask_phone(user.mobile), channel=channel)
    return {"sms_sent": True, "sms_simulated": get_channel(channel).simulated,
            "phone_channel": channel}


# ============================================================
# REGISTER
# ============================================================

class RegisterView(APIView):
    """Always answers ``200`` with the same neutral body - whether the e-mail
    is new, already registered or the mobile number collides - so neither the
    status code nor the message reveals that an account exists.
    """

    permission_classes = [AllowAny]
    throttle_classes = [RegisterRateThrottle]
    throttle_scope = "auth_register"

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        email = data["email"]
        existing = User.objects.filter(email__iexact=email).first()

        if existing:
            # Do not disclose that the account exists. If it is still
            # unverified, quietly (re)send a code so the flow works.
            if not existing.is_verified:
                try:
                    code = issue_otp(existing, purpose=OTPVerification.PURPOSE_REGISTER)
                    email_events.send_email_verification_otp(
                        existing, code, expiry_minutes=_otp_expiry_minutes()
                    )
                except OTPCooldownError:
                    pass
            log_security_event(
                "register_attempt_existing", request=request,
                email=mask_email(email), outcome="ok",
            )
            return Response({"detail": NEUTRAL_REGISTER_MSG}, status=status.HTTP_200_OK)

        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    username=email,
                    email=email,
                    name=data["name"],
                    mobile=data["mobile"],          # E.164
                    phone_country=data["country"],
                    password=data["password"],
                    is_verified=False,
                )
        except IntegrityError:
            # e.g. mobile already taken - stay neutral.
            log_security_event(
                "register_integrity_conflict", request=request,
                email=mask_email(email), outcome="fail",
            )
            return Response({"detail": NEUTRAL_REGISTER_MSG}, status=status.HTTP_200_OK)

        code = issue_otp(user, purpose=OTPVerification.PURPOSE_REGISTER)
        email_events.send_email_verification_otp(
            user, code, expiry_minutes=_otp_expiry_minutes()
        )
        log_security_event("register", request=request, user=user, email=mask_email(email))

        return Response({"detail": NEUTRAL_REGISTER_MSG}, status=status.HTTP_200_OK)


# ============================================================
# VERIFY OTP
# ============================================================

class VerifyOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [OTPVerifyRateThrottle]
    throttle_scope = "auth_otp"

    def post(self, request):
        serializer = VerifyOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        email = serializer.validated_data["email"]
        code = serializer.validated_data["otp"]

        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            # Same shape/timing as a wrong code -> no enumeration.
            log_security_event(
                "otp_verify", request=request, email=mask_email(email), outcome="fail",
                reason="no_user",
            )
            return Response({"detail": GENERIC_OTP_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        ok, reason = verify_otp(user, code, purpose=OTPVerification.PURPOSE_REGISTER)

        if not ok:
            log_security_event(
                "otp_verify", request=request, user=user, outcome="fail", reason=reason,
            )
            if reason == "too_many_attempts":
                return Response(
                    {"detail": "Too many incorrect attempts. Please request a new code."},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            return Response({"detail": GENERIC_OTP_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        mark_email_verified(user)
        log_security_event("otp_verify", request=request, user=user, outcome="ok")

        if user.is_verified:
            return Response(
                {
                    "detail": "Account verified successfully. You can now log in.",
                    "next": "login",
                    "verification": verification_state(user),
                },
                status=status.HTTP_200_OK,
            )

        # E-mail confirmed; the phone is next. The SMS is only sent now.
        payload = {
            "detail": "Email verified. Now enter the code we sent to your mobile number.",
            "next": "phone",
        }
        if user.mobile and not user.phone_verified:
            payload.update(_try_send_phone_otp(
                user, request, serializer.validated_data["phone_channel"],
            ))
        payload["verification"] = verification_state(user)
        return Response(payload, status=status.HTTP_200_OK)


# ============================================================
# VERIFY PHONE OTP  (registration step 2 - SMS code)
# ============================================================

class VerifyPhoneOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [OTPVerifyRateThrottle]
    throttle_scope = "auth_otp"

    def post(self, request):
        serializer = VerifyPhoneOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]

        user = User.objects.filter(email__iexact=email, email_verified=True).first()
        if user is None:
            log_security_event(
                "phone_otp_verify", request=request, email=mask_email(email),
                outcome="fail", reason="no_user",
            )
            return Response({"detail": GENERIC_OTP_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        ok, reason = confirm_phone_otp(user, serializer.validated_data["otp"])
        if not ok:
            log_security_event(
                "phone_otp_verify", request=request, user=user, outcome="fail", reason=reason,
            )
            if reason == "too_many_attempts":
                return Response(
                    {"detail": "Too many incorrect attempts. Please request a new code."},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            if reason == "phone_in_use":
                return Response(
                    {"detail": "This mobile number is already in use by another account."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response({"detail": GENERIC_OTP_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        log_security_event("phone_otp_verify", request=request, user=user, outcome="ok")
        return Response(
            {
                "detail": "Mobile number verified. Your account is ready - you can now log in.",
                "next": "login",
                "verification": verification_state(user),
            },
            status=status.HTTP_200_OK,
        )


class ResendPhoneOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [OTPResendRateThrottle, SMSSendRateThrottle]
    throttle_scope = "auth_otp_resend"

    def post(self, request):
        serializer = ResendPhoneOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        channel = serializer.validated_data["channel"]

        # Only an account whose e-mail is already proven can trigger a phone
        # code (SMS or WhatsApp).
        user = User.objects.filter(
            email__iexact=email, email_verified=True, phone_verified=False,
        ).exclude(mobile=None).first()
        if user is not None:
            try:
                send_phone_otp(user, user.mobile, channel=channel)
            except PhoneVerificationError as exc:
                log_security_event(
                    "phone_otp_resend", request=request, user=user, outcome="fail",
                    reason=exc.code, channel=channel,
                )
                return Response(_phone_error_payload(exc), status=exc.status)
            log_security_event("phone_otp_resend", request=request, user=user,
                               channel=channel)
            return Response(
                {"detail": "A new code has been sent to your mobile number"
                           + (" on WhatsApp." if channel == "whatsapp" else "."),
                 "sms_simulated": get_channel(channel).simulated,
                 "phone_channel": channel},
                status=status.HTTP_200_OK,
            )

        return Response(
            {"detail": "If verification is pending for this account, a new code has been sent."},
            status=status.HTTP_200_OK,
        )


# ============================================================
# RESEND OTP
# ============================================================

class ResendOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [OTPResendRateThrottle]
    throttle_scope = "auth_otp_resend"

    def post(self, request):
        serializer = ResendOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]

        user = User.objects.filter(email__iexact=email, is_verified=False).first()
        if user is not None:
            try:
                code = issue_otp(user, purpose=OTPVerification.PURPOSE_REGISTER)
                email_events.send_email_verification_otp(
                    user, code, expiry_minutes=_otp_expiry_minutes(),
                    event="email_verification_otp_resend",
                )
                log_security_event("otp_resend", request=request, user=user)
            except OTPCooldownError as exc:
                return Response(
                    {
                        "detail": "A code was sent recently. Please wait before requesting another.",
                        "retry_after": exc.seconds_remaining,
                    },
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )

        return Response({"detail": NEUTRAL_REGISTER_MSG}, status=status.HTTP_200_OK)


# ============================================================
# LOGIN
# ============================================================

class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]
    throttle_scope = "auth_login"

    INVALID_CREDENTIALS = "Invalid email or password."

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        email = serializer.validated_data["email"]
        password = serializer.validated_data["password"]
        ip = getattr(request, "client_ip", "") or request.META.get("REMOTE_ADDR", "")
        ua = request.META.get("HTTP_USER_AGENT", "")[:256]

        locked, remaining = LoginAttempt.is_locked(email=email, ip=ip)
        if locked:
            log_security_event(
                "login", request=request, email=mask_email(email), outcome="locked",
            )
            return Response(
                {
                    "detail": "Too many failed attempts. Try again later.",
                    "retry_after": remaining,
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        # The e-mail is the sign-in identifier, but ModelBackend matches the
        # `username` column exactly. Older accounts (mixed-case usernames) and
        # operator-created superusers (username "admin", ...) have a username
        # that differs from the lower-cased e-mail, so resolve it first.
        account = User.objects.filter(email__iexact=email).only("username").first()
        user = authenticate(
            request,
            username=account.username if account else email,
            password=password,
        )

        if user is None:
            self._record(email, None, False, ip, ua)
            self._maybe_alert_lockout(email, ip)
            log_security_event(
                "login", request=request, email=mask_email(email), outcome="fail",
            )
            return Response(
                {"detail": self.INVALID_CREDENTIALS}, status=status.HTTP_401_UNAUTHORIZED
            )

        if not user.is_active:
            self._record(email, user, False, ip, ua)
            log_security_event("login", request=request, user=user, outcome="fail",
                               reason="inactive")
            return Response(
                {"detail": self.INVALID_CREDENTIALS}, status=status.HTTP_401_UNAUTHORIZED
            )

        if not user.is_verified:
            # Accounts that confirmed their e-mail while the phone OTP was
            # still required are re-evaluated against the current rule
            # (e.g. e-mail-only registration): only reached with the correct
            # password, and it never sets phone_verified.
            refresh_account_verification(user)

        if not user.is_verified:
            # Deliberate trade-off: this distinct 403 is only reachable with
            # the CORRECT password, so it does confirm the password of an
            # account whose e-mail was never verified. It is kept because
            # the app needs it to send the user to the OTP screen; such an
            # account cannot be used without the code e-mailed to its owner,
            # and lockout + throttling still limit guessing.
            self._record(email, user, False, ip, ua)
            log_security_event("login", request=request, user=user, outcome="fail",
                               reason="unverified")
            # Send a fresh code for the first missing step so the
            # verification screen is usable straight away (the one from
            # registration has usually expired by now).
            body = {
                "detail": "Your account is not verified. Please verify it to continue.",
                "code": "account_unverified",
            }
            if not user.email_verified:
                try:
                    code = issue_otp(user, purpose=OTPVerification.PURPOSE_REGISTER)
                    email_events.send_email_verification_otp(
                        user, code, expiry_minutes=_otp_expiry_minutes(),
                        event="email_verification_otp_resend",
                    )
                except OTPCooldownError:
                    pass
            elif user.mobile and not user.phone_verified:
                body.update(_try_send_phone_otp(user, request))
            body["verification"] = verification_state(user)
            return Response(body, status=status.HTTP_403_FORBIDDEN)

        self._record(email, user, True, ip, ua)

        refresh = RefreshToken.for_user(user)
        log_security_event("login", request=request, user=user, outcome="ok")
        email_events.send_login_alert(
            user, ip=ip or "unknown", user_agent=ua or "unknown",
            when=format_for_user(timezone.now(), user),
        )

        return Response(
            {
                "access": str(refresh.access_token),
                "refresh": str(refresh),
                "user": MeSerializer(user).data,
            },
            status=status.HTTP_200_OK,
        )

    # -- helpers ------------------------------------------------------
    def _record(self, email, user, successful, ip, ua):
        LoginAttempt.objects.create(
            email=email, user=user, successful=successful, ip=ip or "", user_agent=ua or "",
        )

    def _maybe_alert_lockout(self, email, ip):
        locked, remaining = LoginAttempt.is_locked(email=email, ip=ip)
        if not locked:
            return
        user = User.objects.filter(email__iexact=email).first()
        if user is not None:
            email_events.send_account_locked(
                user, unlock_minutes=max(1, remaining // 60) or 15,
            )
            log_security_event("account_locked", user=user, outcome="locked")


# ============================================================
# PHONE OTP CHANNELS  (which delivery channels work right now)
# ============================================================

class OTPChannelsView(APIView):
    """``{"sms": bool, "whatsapp": bool}`` so the app can offer only the
    channels that can deliver. Configuration only - no account data and no
    credentials."""

    permission_classes = [AllowAny]

    def get(self, request):
        return Response(channel_availability())


# ============================================================
# MOBILE SIGN-IN  (one-time code by SMS or WhatsApp)
#
# POST /api/accounts/login/otp/request/  {mobile, country, channel}
# POST /api/accounts/login/otp/verify/   {mobile, country, otp}
#
# Signs in an EXISTING account only - never creates one - and only an
# account whose number was itself proven by OTP (phone_verified) and which
# is active and verified. Same JWT pair and user object as e-mail login, so
# roles, admin access and session expiry behave exactly the same.
#
# No account enumeration: every outcome that depends on the account (no
# such number, unverified, daily cap, delivery failure) gets the same
# neutral 200. Only account-independent problems are reported: an invalid
# number, a channel that is not configured, and the per-number resend
# cooldown, which is applied to every number, registered or not.
# ============================================================

NEUTRAL_LOGIN_OTP_MSG = (
    "If this number belongs to a verified HOMLYO account, a sign-in code "
    "has been sent to it by {label}. It expires in {minutes} minutes."
)


def _mobile_login_account(e164):
    """The account that may sign in with ``e164``, or None."""
    return User.objects.filter(
        mobile=e164, phone_verified=True, is_verified=True, is_active=True,
    ).first()


def _login_cooldown_key(e164):
    # Keyed hash: the cache never holds the phone number itself.
    return "otp:login:cooldown:" + hash_code(e164, salt="homlyo.otp.login.cooldown")


class MobileLoginRequestView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [OTPResendRateThrottle, SMSSendRateThrottle]
    throttle_scope = "auth_otp_resend"

    def post(self, request):
        serializer = MobileLoginRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        e164 = serializer.validated_data["mobile"]
        channel = get_channel(serializer.validated_data["channel"])

        if not channel.available:
            exc = channel_unavailable_error(channel)
            return Response(_phone_error_payload(exc), status=exc.status)

        # Per-number cooldown for every number, so a 429 says nothing about
        # whether the number is registered.
        cooldown = getattr(settings, "OTP_RESEND_COOLDOWN_SECONDS", 60)
        key = _login_cooldown_key(e164)
        now = timezone.now().timestamp()
        ready_at = cache.get(key)
        if ready_at and ready_at > now:
            return Response(
                {"detail": "A code was sent recently. Please wait before requesting another.",
                 "code": "cooldown", "retry_after": max(1, int(ready_at - now))},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        cache.set(key, now + cooldown, cooldown)

        user = _mobile_login_account(e164)
        if user is None:
            log_security_event(
                "mobile_login_request", request=request, outcome="fail", reason="no_account",
                phone=mask_phone(e164), channel=channel.name,
            )
        else:
            try:
                send_phone_otp(
                    user, e164, channel=channel.name,
                    purpose=OTPVerification.PURPOSE_PHONE_LOGIN,
                )
                log_security_event(
                    "mobile_login_request", request=request, user=user,
                    phone=mask_phone(e164), channel=channel.name,
                )
            except PhoneVerificationError as exc:
                # Neutral to the caller (see above); recorded for operators.
                log_security_event(
                    "mobile_login_request", request=request, user=user, outcome="fail",
                    reason=exc.code, phone=mask_phone(e164), channel=channel.name,
                )

        return Response(
            {
                "detail": NEUTRAL_LOGIN_OTP_MSG.format(
                    label=channel.label, minutes=_otp_expiry_minutes(),
                ),
                "channel": channel.name,
                "retry_after": cooldown,
                # Channel-wide (development console provider), not per account.
                "simulated": channel.simulated,
            },
            status=status.HTTP_200_OK,
        )


class MobileLoginVerifyView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [OTPVerifyRateThrottle]
    throttle_scope = "auth_otp"

    def post(self, request):
        serializer = MobileLoginVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        e164 = serializer.validated_data["mobile"]
        ip = getattr(request, "client_ip", "") or request.META.get("REMOTE_ADDR", "")
        ua = request.META.get("HTTP_USER_AGENT", "")[:256]
        # Lockout per (number, IP) - the same rule as e-mail sign-in, keyed
        # on the number so it applies whether or not it is registered.
        identifier = f"phone:{e164}"

        locked, remaining = LoginAttempt.is_locked(email=identifier, ip=ip)
        if locked:
            log_security_event(
                "mobile_login", request=request, phone=mask_phone(e164), outcome="locked",
            )
            return Response(
                {"detail": "Too many failed attempts. Try again later.",
                 "retry_after": remaining},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        user = _mobile_login_account(e164)
        ok, reason = False, "no_account"
        if user is not None:
            ok, reason, record = verify_otp(
                user, serializer.validated_data["otp"],
                purpose=OTPVerification.PURPOSE_PHONE_LOGIN, return_record=True,
            )
            # The code must have been sent to the number the account still has.
            if ok and record.target_phone != user.mobile:
                ok, reason = False, "number_changed"

        if not ok:
            LoginAttempt.objects.create(
                email=identifier, user=user, successful=False, ip=ip or "", user_agent=ua,
            )
            log_security_event(
                "mobile_login", request=request, user=user, phone=mask_phone(e164),
                outcome="fail", reason=reason,
            )
            if reason == "too_many_attempts":
                return Response(
                    {"detail": "Too many incorrect attempts. Please request a new code."},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            return Response({"detail": GENERIC_OTP_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        LoginAttempt.objects.create(
            email=identifier, user=user, successful=True, ip=ip or "", user_agent=ua,
        )
        refresh = RefreshToken.for_user(user)
        log_security_event("mobile_login", request=request, user=user, outcome="ok")
        email_events.send_login_alert(
            user, ip=ip or "unknown", user_agent=ua or "unknown",
            when=format_for_user(timezone.now(), user),
        )
        return Response(
            {
                "access": str(refresh.access_token),
                "refresh": str(refresh),
                "user": MeSerializer(user).data,
            },
            status=status.HTTP_200_OK,
        )


# ============================================================
# LOGOUT  (refresh-token revocation)
# ============================================================

class LogoutAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = LogoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            token = RefreshToken(serializer.validated_data["refresh"])
            token.blacklist()
        except TokenError:
            # Do not leak whether the token was valid.
            log_security_event("logout", request=request, user=request.user, outcome="fail")
            return Response(
                {"detail": "Logout processed."}, status=status.HTTP_205_RESET_CONTENT
            )

        log_security_event("logout", request=request, user=request.user, outcome="ok")
        return Response({"detail": "Logout successful."}, status=status.HTTP_205_RESET_CONTENT)


# ============================================================
# CURRENT USER
# ============================================================

class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(MeSerializer(request.user).data)


# ============================================================
# E-MAIL CHANGE
#
# POST /api/accounts/email-change/          {new_email, password}
# POST /api/accounts/email-change/confirm/  {otp}
#
# The sign-in e-mail only changes after the user proves control of the new
# address with a one-time code sent there. The old address is notified.
# ============================================================

class EmailChangeRequestView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [EmailChangeRateThrottle]
    throttle_scope = "auth_otp_resend"

    def post(self, request):
        serializer = EmailChangeRequestSerializer(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        new_email = serializer.validated_data["new_email"]
        user = request.user

        if User.objects.filter(email__iexact=new_email).exclude(pk=user.pk).exists():
            log_security_event(
                "email_change_request", request=request, user=user, outcome="fail",
                reason="in_use",
            )
            return Response(
                {"detail": "This email address is already in use.",
                 "errors": {"new_email": ["This email address is already in use."]}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            code = issue_otp(
                user, purpose=OTPVerification.PURPOSE_EMAIL_CHANGE, target_email=new_email,
            )
        except OTPCooldownError as exc:
            return Response(
                {
                    "detail": "A code was sent recently. Please wait before requesting another.",
                    "retry_after": exc.seconds_remaining,
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        email_events.send_email_change_otp(
            user, code, new_email=new_email, expiry_minutes=_otp_expiry_minutes(),
        )
        log_security_event(
            "email_change_request", request=request, user=user,
            new_email=mask_email(new_email),
        )
        return Response(
            {"detail": f"A confirmation code has been sent to {new_email}."},
            status=status.HTTP_200_OK,
        )


class EmailChangeConfirmView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [OTPVerifyRateThrottle]
    throttle_scope = "auth_otp"

    def post(self, request):
        serializer = EmailChangeConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user

        ok, reason, record = verify_otp(
            user, serializer.validated_data["otp"],
            purpose=OTPVerification.PURPOSE_EMAIL_CHANGE, return_record=True,
        )
        if not ok or not record or not record.target_email:
            log_security_event(
                "email_change_confirm", request=request, user=user, outcome="fail",
                reason=reason,
            )
            if reason == "too_many_attempts":
                return Response(
                    {"detail": "Too many incorrect attempts. Please request a new code."},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            return Response({"detail": GENERIC_OTP_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        new_email = record.target_email.strip().lower()
        old_email = user.email
        try:
            with transaction.atomic():
                user.email = new_email
                user.username = new_email
                user.save(update_fields=["email", "username"])
        except IntegrityError:
            return Response(
                {"detail": "This email address is already in use."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        email_events.send_email_changed_notice(user, old_email=old_email, new_email=new_email)
        log_security_event("email_change_confirm", request=request, user=user, outcome="ok")
        return Response(
            {"detail": "Your email address has been updated.", "user": MeSerializer(user).data},
            status=status.HTTP_200_OK,
        )


# ============================================================
# PHONE VERIFY / CHANGE  (signed-in users)
#
# POST /api/accounts/phone/          {mobile, country, password?}
# POST /api/accounts/phone/confirm/  {otp}
#
# Used by accounts created before phone OTP existed (verify the number on
# file) and by anyone moving to a new number. The number on the account only
# changes once the SMS code sent to the NEW number is confirmed.
# ============================================================

class PhoneChangeRequestView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [EmailChangeRateThrottle, SMSSendRateThrottle]
    throttle_scope = "auth_otp_resend"

    def post(self, request):
        serializer = PhoneChangeRequestSerializer(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        target = serializer.validated_data["mobile"]
        user = request.user
        try:
            send_phone_otp(user, target)
        except PhoneVerificationError as exc:
            log_security_event(
                "phone_change_request", request=request, user=user, outcome="fail",
                reason=exc.code,
            )
            return Response(_phone_error_payload(exc), status=exc.status)

        log_security_event(
            "phone_change_request", request=request, user=user, phone=mask_phone(target),
        )
        return Response(
            {
                "detail": f"A verification code has been sent to {mask_phone(target)}.",
                "sms_simulated": sms_is_simulated(),
            },
            status=status.HTTP_200_OK,
        )


class PhoneChangeConfirmView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [OTPVerifyRateThrottle]
    throttle_scope = "auth_otp"

    def post(self, request):
        serializer = PhoneConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        old_mobile = user.mobile

        ok, reason = confirm_phone_otp(user, serializer.validated_data["otp"])
        if not ok:
            log_security_event(
                "phone_change_confirm", request=request, user=user, outcome="fail",
                reason=reason,
            )
            if reason == "too_many_attempts":
                return Response(
                    {"detail": "Too many incorrect attempts. Please request a new code."},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            if reason == "phone_in_use":
                return Response(
                    {"detail": "This mobile number is already in use."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response({"detail": GENERIC_OTP_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        if user.mobile != old_mobile:
            email_events.send_profile_updated(user, changed_fields=["mobile"])
        log_security_event("phone_change_confirm", request=request, user=user, outcome="ok")
        return Response(
            {"detail": "Your mobile number is verified.", "user": MeSerializer(user).data},
            status=status.HTTP_200_OK,
        )


# ============================================================
# PASSWORD RESET - REQUEST
# ============================================================

class PasswordResetRequestView(APIView):
    """Forgot password, step 1: e-mail a one-time code (and a fallback link).

    Always answers neutrally, so it never reveals whether an account exists.
    A repeat request inside the OTP resend cooldown sends nothing new (the
    previous code and link stay valid) and still answers neutrally.
    """

    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]

        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user is not None:
            ip = getattr(request, "client_ip", "") or request.META.get("REMOTE_ADDR", "")
            try:
                code = issue_otp(user, purpose=OTPVerification.PURPOSE_PASSWORD_RESET)
            except OTPCooldownError:
                code = None
                log_security_event(
                    "password_reset_request", request=request, user=user,
                    outcome="fail", reason="cooldown",
                )
            if code is not None:
                raw_token = issue_password_reset_token(user, ip=ip)
                reset_url = f"{_frontend_url()}/reset-password?token={raw_token}"
                email_events.send_password_reset(
                    user, reset_url=reset_url,
                    expiry_minutes=max(1, _reset_ttl_minutes()),
                    code=code, code_expiry_minutes=_otp_expiry_minutes(),
                )
                log_security_event("password_reset_request", request=request, user=user)
        else:
            log_security_event(
                "password_reset_request", request=request, email=mask_email(email),
                outcome="fail", reason="no_user",
            )

        return Response(
            {
                "detail": NEUTRAL_RESET_MSG,
                "code_expiry_minutes": _otp_expiry_minutes(),
                "resend_after": getattr(settings, "OTP_RESEND_COOLDOWN_SECONDS", 60),
            },
            status=status.HTTP_200_OK,
        )


# ============================================================
# PASSWORD RESET - VERIFY CODE
# ============================================================

class PasswordResetVerifyOTPView(APIView):
    """Forgot password, step 2: check the e-mailed code.

    On success the code is used up and a fresh single-use reset token (the
    same kind the e-mailed link carries) is returned for step 3. The code
    itself is never returned or logged. Unknown e-mail, wrong, expired or
    already-used code all get the same answer, so nothing reveals whether an
    account exists; only "too many attempts" (which needs a real code) differs.
    """

    permission_classes = [AllowAny]
    # Same per-IP limit as every other code check; wrong guesses on one code
    # are also capped by OTP_MAX_ATTEMPTS.
    throttle_classes = [OTPVerifyRateThrottle]
    throttle_scope = "auth_otp"

    def post(self, request):
        serializer = PasswordResetVerifyOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]

        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user is None:
            log_security_event(
                "password_reset_otp", request=request, email=mask_email(email),
                outcome="fail", reason="no_user",
            )
            return Response({"detail": RESET_OTP_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        ok, reason = verify_otp(
            user, serializer.validated_data["otp"],
            purpose=OTPVerification.PURPOSE_PASSWORD_RESET,
        )
        if not ok:
            log_security_event(
                "password_reset_otp", request=request, user=user, outcome="fail", reason=reason,
            )
            if reason == "too_many_attempts":
                return Response(
                    {"detail": "Too many incorrect attempts. Please request a new code.",
                     "code": "too_many_attempts"},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            return Response({"detail": RESET_OTP_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        ip = getattr(request, "client_ip", "") or request.META.get("REMOTE_ADDR", "")
        raw_token = issue_password_reset_token(user, ip=ip)
        log_security_event("password_reset_otp", request=request, user=user, outcome="ok")
        return Response(
            {"detail": "Code verified. Choose a new password.", "reset_token": raw_token},
            status=status.HTTP_200_OK,
        )


# ============================================================
# PASSWORD RESET - CONFIRM
# ============================================================

class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        record = consume_password_reset_token(serializer.validated_data["token"])
        if record is None:
            log_security_event(
                "password_reset_confirm", request=request, outcome="fail",
                reason="bad_token",
            )
            return Response(
                {"detail": "This reset link is invalid or has expired."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = record.user
        with transaction.atomic():
            user.set_password(serializer.validated_data["new_password"])
            user.save(update_fields=["password"])
            revoke_all_refresh_tokens(user)
            # Any reset code or link still outstanding is now void.
            OTPVerification.objects.filter(
                user=user, purpose=OTPVerification.PURPOSE_PASSWORD_RESET, is_verified=False,
            ).update(is_verified=True, consumed_at=timezone.now())
            PasswordResetToken.objects.filter(user=user, used_at__isnull=True).update(
                used_at=timezone.now(),
            )

        ip = getattr(request, "client_ip", "") or request.META.get("REMOTE_ADDR", "")
        email_events.send_password_changed(user, ip=ip or "unknown")
        log_security_event("password_reset_confirm", request=request, user=user, outcome="ok")

        return Response(
            {"detail": "Your password has been reset. Please log in."},
            status=status.HTTP_200_OK,
        )


# ============================================================
# module helpers
# ============================================================

def _frontend_url():
    from django.conf import settings

    return getattr(settings, "FRONTEND_BASE_URL", "http://localhost:5173").rstrip("/")


def _reset_ttl_minutes():
    from django.conf import settings

    return getattr(settings, "PASSWORD_RESET_TTL_SECONDS", 900) // 60

