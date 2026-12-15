# ============================================================
# HOMLYO ACCOUNTS MODELS
# ============================================================

from django.conf import settings
from django.contrib.auth.models import AbstractUser, UserManager
from django.db import models
from django.utils import timezone


class HomlyoUserManager(UserManager):
    """Default manager with two HOMLYO-specific tweaks.

    * ``createsuperuser`` accounts are marked ``is_verified`` (they are created
      by an operator on the server, so there is no e-mail OTP to complete) and
      get the ``admin`` application role, so they can sign in to the React
      app immediately.
    * the username always mirrors the e-mail address.
    """

    def create_superuser(self, username=None, email=None, password=None, **extra_fields):
        extra_fields.setdefault("is_verified", True)
        extra_fields.setdefault("email_verified", True)
        extra_fields.setdefault("role", "admin")
        # Sign-in is by e-mail, so the username always mirrors it.
        username = (email or username or "").strip().lower()
        return super().create_superuser(username, email, password, **extra_fields)


# ============================================================
# CUSTOM USER MODEL
# ============================================================

class User(AbstractUser):
    """HOMLYO user.

    ``username`` is kept (Django internals rely on it) but the login
    identifier is always the e-mail address.
    """

    ROLE_USER = "user"
    ROLE_ADMIN = "admin"
    ROLE_SECURITY = "security_executive"
    ROLE_LEGAL = "legal_expert"

    ROLE_CHOICES = (
        (ROLE_USER, "User"),
        (ROLE_ADMIN, "Admin"),
        (ROLE_SECURITY, "Security Executive"),
        (ROLE_LEGAL, "Legal Expert"),
    )

    # Staff-level roles that may access privileged / back-office endpoints.
    STAFF_ROLES = {ROLE_ADMIN, ROLE_SECURITY, ROLE_LEGAL}

    name = models.CharField(max_length=150, blank=True)
    email = models.EmailField(unique=True)
    # Required at self-registration (RegisterSerializer) but nullable so that
    # operator-created accounts (createsuperuser) without a number do not
    # collide on the unique constraint ("" == "" but NULL != NULL).
    # Stored in E.164 ("+919876543210", "+447700900123") so the unique
    # constraint is the international duplicate check (accounts/phone.py).
    # A few pre-E.164 values that were not valid numbers are kept verbatim
    # by migration 0006 rather than guessed at.
    mobile = models.CharField(max_length=20, unique=True, null=True, blank=True)
    # ISO 3166-1 alpha-2 country of ``mobile`` ("IN", "GB", ...).
    phone_country = models.CharField(max_length=2, blank=True)

    role = models.CharField(max_length=30, choices=ROLE_CHOICES, default=ROLE_USER)

    # --- verification -------------------------------------------------
    # The two proofs are tracked independently; ``is_verified`` is the
    # account-level gate every sign-in and API check already relies on.
    #
    # New registrations: is_verified becomes True once the e-mail OTP is
    # confirmed - plus the phone (SMS) OTP only when
    # settings.REGISTRATION_REQUIRE_PHONE_VERIFICATION is on (see
    # accounts.verification.refresh_account_verification). phone_verified is
    # only ever set by a confirmed phone code.
    #
    # Accounts that were verified before phone OTP existed keep
    # is_verified=True (email_verified=True, phone_verified=False) so that
    # existing users are not locked out; the app asks them to verify their
    # phone from the profile page.
    is_verified = models.BooleanField(default=False)
    email_verified = models.BooleanField(default=False)
    email_verified_at = models.DateTimeField(null=True, blank=True)
    phone_verified = models.BooleanField(default=False)
    phone_verified_at = models.DateTimeField(null=True, blank=True)

    # IANA time zone ("Asia/Kolkata", "Europe/London") the user chose for
    # displaying dates. Blank = use the browser's zone. Timestamps are always
    # stored in UTC (USE_TZ=True); this is a display preference only.
    timezone = models.CharField(max_length=64, blank=True)

    objects = HomlyoUserManager()

    def __str__(self):
        return self.email

    def save(self, *args, **kwargs):
        # Normalise the e-mail and keep username in sync with it.
        if self.email:
            self.email = self.email.strip().lower()
            if not self.username:
                self.username = self.email
        if not (self.mobile or "").strip():
            self.mobile = None
        super().save(*args, **kwargs)

    @property
    def pending_verifications(self):
        """Which proofs are still missing before the account can be verified,
        e.g. ["phone"]. The phone is only listed while
        settings.REGISTRATION_REQUIRE_PHONE_VERIFICATION is on."""
        pending = []
        if not self.email_verified:
            pending.append("email")
        if not self.phone_verified and getattr(
            settings, "REGISTRATION_REQUIRE_PHONE_VERIFICATION", False
        ):
            pending.append("phone")
        return pending

    # -- role helpers ---------------------------------------------------
    @property
    def is_admin_role(self):
        return self.role == self.ROLE_ADMIN or self.is_superuser

    @property
    def is_privileged(self):
        return self.is_superuser or self.is_staff or self.role in self.STAFF_ROLES

    @property
    def can_review_verification(self):
        """Legal team: decide property verification and review documents."""
        return self.is_admin_role or self.is_staff or self.role == self.ROLE_LEGAL

    @property
    def can_manage_assessments(self):
        """Security team: run the Secure Property assessment queue."""
        return self.is_admin_role or self.is_staff or self.role == self.ROLE_SECURITY

    @property
    def can_access_admin_panel(self):
        """Admin Dashboard (/api/admin/*, /admin/* in the React app).

        Stricter than ``is_admin_role``/``is_staff`` on purpose: the account
        must be active AND verified AND (superuser OR application role
        'admin'). Django ``is_staff`` alone does NOT qualify. Evaluated on the
        database row loaded for each request - never on client input.
        """
        return bool(
            self.is_active
            and self.is_verified
            and (self.is_superuser or self.role == self.ROLE_ADMIN)
        )

    def capabilities(self):
        """Flags the frontend uses to decide which back-office screens to show.

        These only control *visibility*; every action is enforced again by
        the corresponding API permission class.
        """
        return {
            "review_verification": bool(self.can_review_verification),
            "manage_assessments": bool(self.can_manage_assessments),
            "admin": bool(self.is_admin_role or self.is_staff),
        }


# ============================================================
# OTP VERIFICATION
#
# The one-time code is NEVER stored in clear text - only a keyed hash
# is persisted.  Codes are single-use, time-limited and attempt-limited.
# ============================================================

class OTPVerification(models.Model):

    PURPOSE_REGISTER = "register"          # e-mail OTP at registration
    PURPOSE_EMAIL_CHANGE = "email_change"
    PURPOSE_PHONE = "phone"                # SMS/WhatsApp OTP: verify / change a number
    # Sign-in with a verified mobile number. A separate purpose, so a
    # verification code can never sign anyone in (and vice versa).
    PURPOSE_PHONE_LOGIN = "phone_login"
    # Forgot password: a code e-mailed to the account. A separate purpose, so
    # a registration or sign-in code can never reset a password.
    PURPOSE_PASSWORD_RESET = "password_reset"

    PURPOSE_CHOICES = (
        (PURPOSE_REGISTER, "Registration"),
        (PURPOSE_EMAIL_CHANGE, "Email change"),
        (PURPOSE_PHONE, "Phone verification"),
        (PURPOSE_PHONE_LOGIN, "Mobile sign-in"),
        (PURPOSE_PASSWORD_RESET, "Password reset"),
    )
    # Purposes whose codes go to a phone (shared daily caps per number/user).
    PHONE_PURPOSES = (PURPOSE_PHONE, PURPOSE_PHONE_LOGIN)

    CHANNEL_EMAIL = "email"
    CHANNEL_SMS = "sms"
    CHANNEL_WHATSAPP = "whatsapp"
    CHANNEL_CHOICES = (
        (CHANNEL_EMAIL, "Email"), (CHANNEL_SMS, "SMS"), (CHANNEL_WHATSAPP, "WhatsApp"),
    )

    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="otp_verifications"
    )
    purpose = models.CharField(
        max_length=20, choices=PURPOSE_CHOICES, default=PURPOSE_REGISTER
    )

    # Keyed hash (HMAC) of the numeric code.
    code_hash = models.CharField(max_length=128, blank=True)

    # For PURPOSE_EMAIL_CHANGE: the new address the code was sent to. It only
    # becomes the account e-mail once this code is confirmed.
    target_email = models.EmailField(blank=True)
    # For phone purposes: the E.164 number the SMS/WhatsApp code was sent to. It only
    # becomes (or is confirmed as) the account number once this code is
    # confirmed. Also used for the per-number daily SMS cap.
    target_phone = models.CharField(max_length=20, blank=True)
    channel = models.CharField(max_length=8, choices=CHANNEL_CHOICES, default=CHANNEL_EMAIL)

    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()

    attempts = models.PositiveSmallIntegerField(default=0)
    is_verified = models.BooleanField(default=False)  # "consumed"
    consumed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "purpose", "-created_at"]),
            models.Index(fields=["target_phone", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.user.email} - {self.purpose}"

    def is_expired(self):
        return timezone.now() > self.expires_at

    @property
    def is_active(self):
        return not self.is_verified and not self.is_expired()


# ============================================================
# PASSWORD RESET TOKEN
#
# Only a hash of the token is stored; single-use; short lived.
# ============================================================

class PasswordResetToken(models.Model):

    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="password_reset_tokens"
    )
    token_hash = models.CharField(max_length=128, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    requested_ip = models.CharField(max_length=64, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def is_valid(self):
        return self.used_at is None and timezone.now() <= self.expires_at


# ============================================================
# LOGIN ATTEMPT  (brute-force detection / audit)
# ============================================================

class LoginAttempt(models.Model):

    email = models.CharField(max_length=254, db_index=True)
    user = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="login_attempts"
    )
    successful = models.BooleanField(default=False)
    ip = models.CharField(max_length=64, blank=True, db_index=True)
    user_agent = models.CharField(max_length=256, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["email", "-created_at"]),
            models.Index(fields=["ip", "-created_at"]),
        ]

    @classmethod
    def _failures_qs(cls, *, email, ip):
        """Failed attempts for this (email, client IP) pair since the later of
        the failure window start and the pair's last successful sign-in.

        Keying on the *pair* means a third party cannot lock a victim out by
        hammering their e-mail from another network, and users sharing an IP
        (office NAT) do not lock each other out. Distributed guessing from
        many IPs is still limited by the per-IP login throttle
        (THROTTLE_LOGIN).
        """
        from django.conf import settings as _s

        window = getattr(_s, "LOGIN_FAILURE_WINDOW_SECONDS", 900)
        lockout = getattr(_s, "LOGIN_LOCKOUT_SECONDS", 900)
        floor = timezone.now() - timezone.timedelta(seconds=max(window, lockout))

        last_success = (
            cls.objects.filter(email=email, ip=ip, successful=True)
            .order_by("-created_at")
            .values_list("created_at", flat=True)
            .first()
        )
        if last_success and last_success > floor:
            floor = last_success

        return cls.objects.filter(
            email=email, ip=ip, successful=False, created_at__gt=floor
        )

    @classmethod
    def is_locked(cls, *, email, ip):
        """Return ``(locked, seconds_remaining)``."""
        from django.conf import settings as _s

        threshold = getattr(_s, "LOGIN_MAX_FAILED_ATTEMPTS", 5)
        lockout = getattr(_s, "LOGIN_LOCKOUT_SECONDS", 900)

        failures = cls._failures_qs(email=email, ip=ip)
        if failures.count() < threshold:
            return False, 0

        newest = failures.order_by("-created_at").values_list("created_at", flat=True).first()
        if not newest:
            return False, 0
        unlock_at = newest + timezone.timedelta(seconds=lockout)
        remaining = int((unlock_at - timezone.now()).total_seconds())
        return (remaining > 0), max(remaining, 0)
