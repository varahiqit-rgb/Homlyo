"""
Django settings for the HOMLYO / SecureMyProperty project.

All environment-specific and secret values are read from environment
variables (loaded from backend/.env in development).  Nothing secret is
hard-coded in this file.

Key switches:

    DJANGO_ENV   -> "development" (default) or "production"
    DJANGO_DEBUG -> "True" / "False"

See backend/.env.example for the full list of supported variables.
"""

import os
import sys
from pathlib import Path
from datetime import timedelta

from dotenv import load_dotenv


# ============================================================
# PATHS
# ============================================================

BASE_DIR = Path(__file__).resolve().parent.parent

# Configuration sources, highest priority first:
#   1. real process environment variables (platform / secret manager)
#   2. optional: the file named by HOMLYO_ENV_FILE (an env file kept outside
#      the project, e.g. on a server). It is read at every process start.
#   3. backend/.env (local development; never committed)
_ENV_FILE = os.getenv("HOMLYO_ENV_FILE", "").strip()
if _ENV_FILE:
    if not Path(_ENV_FILE).is_file():
        raise RuntimeError(
            f"HOMLYO_ENV_FILE points at {_ENV_FILE}, which does not exist. "
            "Create it from backend/.env.example, or unset HOMLYO_ENV_FILE."
        )
    load_dotenv(_ENV_FILE, override=False)
else:
    load_dotenv(BASE_DIR / ".env")


# ============================================================
# SMALL ENV HELPERS
# ============================================================

def env(key, default=None):
    value = os.getenv(key)
    return value if value not in (None, "") else default


def env_bool(key, default=False):
    value = os.getenv(key)
    if value is None or value == "":
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def env_list(key, default=None):
    value = os.getenv(key)
    if not value:
        return list(default or [])
    return [item.strip() for item in value.split(",") if item.strip()]


def env_int(key, default):
    try:
        return int(os.getenv(key, ""))
    except (TypeError, ValueError):
        return default


# ============================================================
# CORE ENVIRONMENT
# ============================================================

DJANGO_ENV = env("DJANGO_ENV", "development").lower()
IS_PRODUCTION = DJANGO_ENV == "production"

DEBUG = env_bool("DJANGO_DEBUG", default=not IS_PRODUCTION)

# Detect test runs so we can relax a few things (throttling, etc.).
RUNNING_TESTS = "test" in sys.argv or env_bool("DJANGO_TESTING", False)


# ------------------------------------------------------------
# SECRET_KEY
#
# Must be provided via the environment.  In development only, we fall
# back to an ephemeral generated key so a fresh checkout still runs.
# ------------------------------------------------------------

SECRET_KEY = env("DJANGO_SECRET_KEY") or env("SECRET_KEY")

if not SECRET_KEY:
    if IS_PRODUCTION:
        raise RuntimeError(
            "DJANGO_SECRET_KEY environment variable is required in production."
        )
    from django.core.management.utils import get_random_secret_key

    SECRET_KEY = get_random_secret_key()


# ------------------------------------------------------------
# HOSTS / CSRF ORIGINS
# ------------------------------------------------------------

ALLOWED_HOSTS = env_list(
    "DJANGO_ALLOWED_HOSTS",
    default=["localhost", "127.0.0.1", "[::1]"] if not IS_PRODUCTION else [],
)

CSRF_TRUSTED_ORIGINS = env_list(
    "DJANGO_CSRF_TRUSTED_ORIGINS",
    default=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    if not IS_PRODUCTION
    else [],
)


# ============================================================
# APPLICATIONS
# ============================================================

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",

    # Third-party
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",

    # HOMLYO applications
    "accounts",
    "properties",
    "security",
    "dashboard",
    "emails",
    "payments",
    "memberships",
    # Admin Dashboard API (/api/admin/). No models of its own.
    "adminpanel",
    # Live Chat (REST + polling), ported from the Homlyo-3 checkpoint.
    "chat",
    # Platform services: agent / builder profiles, saved searches, callbacks.
    "marketplace",
]


# ============================================================
# DJANGO BUILT-IN ADMIN PATH
#
# The React Admin Dashboard owns /admin/... (SPA routes), so Django's own
# admin site lives elsewhere. Configurable so production can use a
# non-guessable path. Normalised to "segment/" (no leading slash).
# ============================================================

def _normalise_admin_path(value):
    value = (value or "").strip().strip("/")
    if not value or value == "admin" or value.startswith("api") or value.startswith("admin/"):
        # "admin" would collide with the React Admin Dashboard routes and
        # "api..." with the REST API.
        value = "django-admin"
    return f"{value}/"


DJANGO_ADMIN_URL = _normalise_admin_path(env("DJANGO_ADMIN_URL", "django-admin"))


# ============================================================
# MIDDLEWARE
#
# CorsMiddleware must sit as high as possible and, in particular,
# before CommonMiddleware.
# ============================================================

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "accounts.middleware.RequestLogContextMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"


# ============================================================
# DATABASE
#
# Defaults to local SQLite.  Set DATABASE_URL (postgres://...) or the
# discrete DB_* variables to use PostgreSQL in production.
# ============================================================

def _database_config():
    url = env("DATABASE_URL")
    if url:
        # Minimal postgres URL parser (avoids adding dj-database-url).
        from urllib.parse import urlparse, unquote

        parsed = urlparse(url)
        if parsed.scheme.startswith("postgres"):
            return {
                "ENGINE": "django.db.backends.postgresql",
                "NAME": unquote(parsed.path.lstrip("/")),
                "USER": unquote(parsed.username or ""),
                "PASSWORD": unquote(parsed.password or ""),
                "HOST": parsed.hostname or "",
                "PORT": str(parsed.port or ""),
                "CONN_MAX_AGE": env_int("DB_CONN_MAX_AGE", 60),
                "OPTIONS": {"sslmode": env("DB_SSLMODE", "require")},
            }

    if env("DB_NAME"):
        return {
            "ENGINE": env("DB_ENGINE", "django.db.backends.postgresql"),
            "NAME": env("DB_NAME"),
            "USER": env("DB_USER", ""),
            "PASSWORD": env("DB_PASSWORD", ""),
            "HOST": env("DB_HOST", "localhost"),
            "PORT": env("DB_PORT", "5432"),
            "CONN_MAX_AGE": env_int("DB_CONN_MAX_AGE", 60),
        }

    return {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }


DATABASES = {"default": _database_config()}


# ============================================================
# CACHE
#
# Used by DRF throttling (login / OTP / payment rate limits). The default
# per-process memory cache is fine for `runserver`; with several worker
# processes set CACHE_URL=redis://host:6379/0 so every worker shares the
# same counters (needs the `redis` package - see requirements-prod.txt).
# ============================================================

def _cache_config():
    url = env("CACHE_URL", "")
    if url.startswith(("redis://", "rediss://")):
        return {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": url,
            "KEY_PREFIX": env("CACHE_KEY_PREFIX", "homlyo"),
        }
    return {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "homlyo-default",
    }


CACHES = {"default": _cache_config()}


# ============================================================
# PASSWORD VALIDATION
# ============================================================

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": env_int("PASSWORD_MIN_LENGTH", 10)},
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

# Use Argon2 when available, otherwise Django's default PBKDF2 chain.
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher",
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.BCryptSHA256PasswordHasher",
]
try:  # pragma: no cover - depends on optional dependency
    import argon2  # noqa: F401

    PASSWORD_HASHERS.insert(0, "django.contrib.auth.hashers.Argon2PasswordHasher")
except Exception:  # pragma: no cover
    pass

# Fast, insecure hashing during the automated test-suite only.
if RUNNING_TESTS:
    PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


# ============================================================
# INTERNATIONALIZATION
# ============================================================

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True


# ============================================================
# STATIC & MEDIA
# ============================================================

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

MEDIA_URL = "media/"
MEDIA_ROOT = Path(env("MEDIA_ROOT", str(BASE_DIR / "media")))
# Listing photos are served by the web server in production (nginx
# `location /media/ { alias ...; }`). Hosts that can't do that can let Django
# serve the *public* media folders instead; private folders stay blocked.
# Off by default. See README "Production deployment".
SERVE_PUBLIC_MEDIA = env_bool("SERVE_PUBLIC_MEDIA", False)

# Hard cap on in-memory upload parsing (2.5 MB default is fine; keep explicit).
DATA_UPLOAD_MAX_MEMORY_SIZE = env_int("DATA_UPLOAD_MAX_MEMORY_SIZE", 5 * 1024 * 1024)
FILE_UPLOAD_MAX_MEMORY_SIZE = env_int("FILE_UPLOAD_MAX_MEMORY_SIZE", 5 * 1024 * 1024)
DATA_UPLOAD_MAX_NUMBER_FIELDS = 1000
FILE_UPLOAD_PERMISSIONS = 0o640

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"


# ============================================================
# CUSTOM USER MODEL
# ============================================================

AUTH_USER_MODEL = "accounts.User"


# ============================================================
# DJANGO REST FRAMEWORK
# ============================================================

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_PARSER_CLASSES": [
        "rest_framework.parsers.JSONParser",
        "rest_framework.parsers.MultiPartParser",
        "rest_framework.parsers.FormParser",
    ],
    "DEFAULT_RENDERER_CLASSES": (
        ["rest_framework.renderers.JSONRenderer"]
        if IS_PRODUCTION
        else [
            "rest_framework.renderers.JSONRenderer",
            "rest_framework.renderers.BrowsableAPIRenderer",
        ]
    ),
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": env_int("API_PAGE_SIZE", 20),
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": env("THROTTLE_ANON", "60/min"),
        "user": env("THROTTLE_USER", "1000/hour"),
        "auth_login": env("THROTTLE_LOGIN", "10/min"),
        "auth_register": env("THROTTLE_REGISTER", "5/min"),
        "auth_otp": env("THROTTLE_OTP", "10/min"),
        "auth_otp_resend": env("THROTTLE_OTP_RESEND", "3/min"),
        # Per client IP, every endpoint that can trigger an SMS.
        "sms_send": env("THROTTLE_SMS_SEND", "10/hour"),
        "password_reset": env("THROTTLE_PASSWORD_RESET", "5/min"),
        "payment": env("THROTTLE_PAYMENT", "20/min"),
        "payment_webhook": env("THROTTLE_PAYMENT_WEBHOOK", "120/min"),
        "enquiry": env("THROTTLE_ENQUIRY", "5/min"),
        "create_property": env("THROTTLE_CREATE_PROPERTY", "20/hour"),
        "property_contact": env("THROTTLE_PROPERTY_CONTACT", "10/hour"),
        # Per admin user, every /api/admin/ endpoint.
        "admin": env("THROTTLE_ADMIN", "300/min"),
        # Live Chat + voice calls: polling (open thread every 2.5 s, incoming
        # calls every 4 s, a call in progress every 2 s, badge every 30 s)
        # and sending.
        "chat_poll": env("THROTTLE_CHAT_POLL", "240/min"),
        "chat_send": env("THROTTLE_CHAT_SEND", "30/min"),
        # Platform services (per user).
        "report_listing": env("THROTTLE_REPORT_LISTING", "10/hour"),
        "site_visit": env("THROTTLE_SITE_VISIT", "10/hour"),
        "callback": env("THROTTLE_CALLBACK", "5/hour"),
        "professional": env("THROTTLE_PROFESSIONAL", "20/hour"),
    },
    "EXCEPTION_HANDLER": "config.exceptions.secure_exception_handler",
}

# ------------------------------------------------------------------
# Voice calls (WebRTC). STUN lets two browsers find a direct route; a TURN
# relay is needed for the minority of networks that block direct audio
# (strict corporate / some mobile NATs). Set WEBRTC_ICE_SERVERS to a JSON
# list in the browser's RTCIceServer shape to add one, e.g.
#   [{"urls": "stun:stun.l.google.com:19302"},
#    {"urls": "turn:turn.example.com:3478", "username": "u", "credential": "p"}]
# ------------------------------------------------------------------
def _ice_servers():
    import json

    from django.core.exceptions import ImproperlyConfigured

    raw = env("WEBRTC_ICE_SERVERS")
    default = [{"urls": ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]}]
    if not raw:
        return default
    try:
        servers = json.loads(raw)
    except ValueError as exc:
        raise ImproperlyConfigured("WEBRTC_ICE_SERVERS must be a JSON list.") from exc
    if not isinstance(servers, list) or not all(isinstance(x, dict) and x.get("urls") for x in servers):
        raise ImproperlyConfigured('WEBRTC_ICE_SERVERS must be a list of {"urls": ...} objects.')
    return servers


WEBRTC_ICE_SERVERS = _ice_servers()

# Disable throttling noise during the automated test-suite unless a test
# explicitly opts back in.
if RUNNING_TESTS:
    REST_FRAMEWORK["DEFAULT_THROTTLE_CLASSES"] = []


# ============================================================
# SIMPLE JWT
# ============================================================

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(
        minutes=env_int("JWT_ACCESS_MINUTES", 15)
    ),
    "REFRESH_TOKEN_LIFETIME": timedelta(
        days=env_int("JWT_REFRESH_DAYS", 1)
    ),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "ALGORITHM": "HS256",
    "SIGNING_KEY": env("JWT_SIGNING_KEY") or env("JWT_SECRET_KEY") or SECRET_KEY,
    "AUTH_HEADER_TYPES": ("Bearer",),
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
    "TOKEN_TYPE_CLAIM": "token_type",
}


# ============================================================
# EMAIL
#
# Without SMTP credentials, development uses the console backend: every
# message (including the OTP verification email) is printed to the
# `runserver` terminal. Filling in EMAIL_HOST / EMAIL_HOST_USER /
# EMAIL_HOST_PASSWORD in backend/.env (e.g. Gmail + an App Password)
# switches to real SMTP - an environment change, no code change.
# Check connectivity with:  python manage.py send_test_email --to <address>
#
# The plain-text body is hard-wrapped to <=72 columns in emails/service.py
# so Django 6.x emits it as 7bit (readable in the dev console) instead of
# base64 (which Python's modern email API uses for any part containing a
# line longer than the 78-column policy limit - that is what hid the OTP).
# ============================================================

_SMTP_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
_CONSOLE_BACKEND = "django.core.mail.backends.console.EmailBackend"

EMAIL_HOST = env("EMAIL_HOST", "localhost")
EMAIL_PORT = env_int("EMAIL_PORT", 587)
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)
EMAIL_USE_SSL = env_bool("EMAIL_USE_SSL", False)
if EMAIL_USE_TLS and EMAIL_USE_SSL:
    raise RuntimeError(
        "EMAIL_USE_TLS and EMAIL_USE_SSL are mutually exclusive "
        "(Gmail: port 587 + EMAIL_USE_TLS=True, or port 465 + EMAIL_USE_SSL=True)."
    )
EMAIL_HOST_USER = env("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", "")  # never hard-coded; env only
EMAIL_TIMEOUT = env_int("EMAIL_TIMEOUT", 15)

EMAIL_IS_GMAIL = EMAIL_HOST.strip().lower() in ("smtp.gmail.com", "smtp.googlemail.com")
if EMAIL_IS_GMAIL:
    # Google displays App Passwords as "abcd efgh ijkl mnop"; accept it
    # pasted with or without the spaces.
    EMAIL_HOST_PASSWORD = EMAIL_HOST_PASSWORD.replace(" ", "")

EMAIL_SMTP_CONFIGURED = bool(
    EMAIL_HOST and EMAIL_HOST != "localhost" and EMAIL_HOST_USER and EMAIL_HOST_PASSWORD
)

# EMAIL_BACKEND blank or "auto" (recommended):
#   SMTP when EMAIL_HOST + EMAIL_HOST_USER + EMAIL_HOST_PASSWORD are all
#   set; otherwise console in development (SMTP in production, where the
#   `email.W002` system check then flags the missing credentials).
# "console", "smtp" or a full dotted backend path force a backend.
_email_backend = (env("EMAIL_BACKEND", "auto") or "auto").strip()
_EMAIL_BACKEND_ALIASES = {"console": _CONSOLE_BACKEND, "smtp": _SMTP_BACKEND}
if _email_backend.lower() == "auto":
    EMAIL_BACKEND = (
        _SMTP_BACKEND if (EMAIL_SMTP_CONFIGURED or IS_PRODUCTION) else _CONSOLE_BACKEND
    )
else:
    EMAIL_BACKEND = _EMAIL_BACKEND_ALIASES.get(_email_backend.lower(), _email_backend)

DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", "HOMLYO <no-reply@homlyo.local>")
SERVER_EMAIL = env("SERVER_EMAIL", DEFAULT_FROM_EMAIL)


def _gmail_sender(value, account):
    """Gmail only sends as the signed-in account (or a verified alias); any
    other From address is rewritten and tends to land in spam. Keep the
    display name, use the Gmail address."""
    from email.utils import formataddr, parseaddr

    name, address = parseaddr(value or "")
    if address.lower() == account.lower():
        return value
    return formataddr((name or "HOMLYO", account))


if EMAIL_IS_GMAIL and EMAIL_HOST_USER and not env_bool("EMAIL_ALLOW_CUSTOM_FROM", False):
    DEFAULT_FROM_EMAIL = _gmail_sender(DEFAULT_FROM_EMAIL, EMAIL_HOST_USER)
    SERVER_EMAIL = _gmail_sender(SERVER_EMAIL, EMAIL_HOST_USER)

# True when the configured backend actually talks to an SMTP server.
EMAIL_IS_SMTP = EMAIL_BACKEND.endswith("smtp.EmailBackend")

# immediate | immediate_retry | queue   (see emails/service.py)
EMAIL_DELIVERY = env("EMAIL_DELIVERY", "immediate_retry").lower()
if EMAIL_DELIVERY not in ("immediate", "immediate_retry", "queue"):
    raise RuntimeError("EMAIL_DELIVERY must be immediate, immediate_retry or queue.")
EMAIL_MAX_ATTEMPTS = env_int("EMAIL_MAX_ATTEMPTS", 5)

# Used to build absolute links inside outgoing emails.
FRONTEND_BASE_URL = env("FRONTEND_BASE_URL", "http://localhost:5173").rstrip("/")
EMAIL_BRAND_NAME = env("EMAIL_BRAND_NAME", "HOMLYO")
EMAIL_SUPPORT_ADDRESS = env("EMAIL_SUPPORT_ADDRESS", "support@homlyo.local")
if EMAIL_IS_SMTP and EMAIL_HOST_USER and EMAIL_SUPPORT_ADDRESS.lower().endswith(".local"):
    # A ".local" placeholder can never receive real mail - deliver website
    # enquiries to the SMTP account itself instead of bouncing them.
    EMAIL_SUPPORT_ADDRESS = EMAIL_HOST_USER


# ============================================================
# CORS
#
# The API is stateless (JWT bearer tokens), so credentials/cookies are
# not shared cross-origin.
# ============================================================

CORS_ALLOWED_ORIGINS = env_list(
    "CORS_ALLOWED_ORIGINS",
    default=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    if not IS_PRODUCTION
    else [],
)
CORS_ALLOW_CREDENTIALS = env_bool("CORS_ALLOW_CREDENTIALS", False)


# ============================================================
# SECURITY HEADERS / COOKIES
# ============================================================

# Always-on hardening (safe in every environment).
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"

SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_AGE = env_int("SESSION_COOKIE_AGE", 60 * 60 * 8)
SESSION_EXPIRE_AT_BROWSER_CLOSE = True

CSRF_COOKIE_HTTPONLY = True
CSRF_COOKIE_SAMESITE = "Lax"

# HTTPS-only hardening (enabled in production, where TLS terminates).
SECURE_SSL_REDIRECT = env_bool("SECURE_SSL_REDIRECT", IS_PRODUCTION)
SESSION_COOKIE_SECURE = env_bool("SESSION_COOKIE_SECURE", IS_PRODUCTION)
CSRF_COOKIE_SECURE = env_bool("CSRF_COOKIE_SECURE", IS_PRODUCTION)

SECURE_HSTS_SECONDS = env_int(
    "SECURE_HSTS_SECONDS", 60 * 60 * 24 * 365 if IS_PRODUCTION else 0
)
SECURE_HSTS_INCLUDE_SUBDOMAINS = env_bool(
    "SECURE_HSTS_INCLUDE_SUBDOMAINS", IS_PRODUCTION
)
SECURE_HSTS_PRELOAD = env_bool("SECURE_HSTS_PRELOAD", IS_PRODUCTION)

# Respect the X-Forwarded-Proto header set by the TLS-terminating proxy.
if env_bool("USE_X_FORWARDED_PROTO", IS_PRODUCTION):
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# Number of reverse proxies in front of Django that append to
# X-Forwarded-For (nginx alone = 1; CDN + nginx = 2). The client IP is read
# from that position counting from the RIGHT, never from the client-controlled
# left side (see accounts.middleware.get_client_ip).
TRUSTED_PROXY_COUNT = env_int("TRUSTED_PROXY_COUNT", 1)


# ============================================================
# AUTH / OTP / LOCKOUT TUNABLES
# ============================================================

OTP_LENGTH = env_int("OTP_LENGTH", 6)
OTP_TTL_SECONDS = env_int("OTP_TTL_SECONDS", 300)
OTP_MAX_ATTEMPTS = env_int("OTP_MAX_ATTEMPTS", 5)
OTP_RESEND_COOLDOWN_SECONDS = env_int("OTP_RESEND_COOLDOWN_SECONDS", 60)

LOGIN_MAX_FAILED_ATTEMPTS = env_int("LOGIN_MAX_FAILED_ATTEMPTS", 5)
LOGIN_FAILURE_WINDOW_SECONDS = env_int("LOGIN_FAILURE_WINDOW_SECONDS", 900)
LOGIN_LOCKOUT_SECONDS = env_int("LOGIN_LOCKOUT_SECONDS", 900)

PASSWORD_RESET_TTL_SECONDS = env_int("PASSWORD_RESET_TTL_SECONDS", 900)


# ============================================================
# SMS (phone-number verification OTP)
#
# REGISTRATION_REQUIRE_PHONE_VERIFICATION decides whether a new account
# needs a phone (SMS/WhatsApp) OTP as well as the e-mail OTP before it can
# sign in.
#   False (default) - the e-mail OTP alone completes registration. The
#                     mobile number is still required and stored, but stays
#                     phone_verified=False until a real code is confirmed.
#                     Use this while no real SMS/WhatsApp provider is set up.
#   True            - e-mail OTP AND phone OTP are both required. The SMS
#                     code is only sent after the e-mail address is
#                     confirmed, so every SMS costs an attacker a working
#                     inbox (limits SMS-pumping / toll fraud). Turn on only
#                     with a working SMS_PROVIDER, together with the
#                     frontend's PHONE_OTP_VERIFICATION_ENABLED flag.
REGISTRATION_REQUIRE_PHONE_VERIFICATION = env_bool(
    "REGISTRATION_REQUIRE_PHONE_VERIFICATION", False
)
#
# SMS_PROVIDER:
#   console  - development: the SMS is written to the server log, marked
#              "NOT DELIVERED" (default in development)
#   twilio   - real delivery; needs the TWILIO_* values
#   disabled - nothing can be sent; phone verification reports that SMS is
#              unavailable (default in production until a provider is set)
#   locmem   - automated tests only
# ============================================================

SMS = {
    "PROVIDER": (
        "locmem" if RUNNING_TESTS
        else env("SMS_PROVIDER", "disabled" if IS_PRODUCTION else "console")
    ).lower(),
    "SENDER_NAME": env("SMS_SENDER_NAME", "HOMLYO"),
    "TWILIO_ACCOUNT_SID": env("TWILIO_ACCOUNT_SID", ""),
    "TWILIO_AUTH_TOKEN": env("TWILIO_AUTH_TOKEN", ""),
    "TWILIO_MESSAGING_SERVICE_SID": env("TWILIO_MESSAGING_SERVICE_SID", ""),
    "TWILIO_FROM_NUMBER": env("TWILIO_FROM_NUMBER", ""),
}

if IS_PRODUCTION and SMS["PROVIDER"] in ("console", "locmem"):
    if not env_bool("SMS_ALLOW_CONSOLE_IN_PRODUCTION", False):
        raise RuntimeError(
            "SMS_PROVIDER=console only logs codes and must not be used with "
            "DJANGO_ENV=production. Configure SMS_PROVIDER=twilio, use "
            "SMS_PROVIDER=disabled, or set SMS_ALLOW_CONSOLE_IN_PRODUCTION=True "
            "for a staging server."
        )

# Abuse limits for SMS codes (on top of the per-IP throttles and the
# OTP_RESEND_COOLDOWN_SECONDS cooldown shared with e-mail codes).
SMS_MAX_PER_NUMBER_PER_DAY = env_int("SMS_MAX_PER_NUMBER_PER_DAY", 5)
SMS_MAX_PER_USER_PER_DAY = env_int("SMS_MAX_PER_USER_PER_DAY", 8)
# Optional ISO country allow/deny lists for SMS destinations, e.g. "IN,GB,US".
# Blank allow-list = every country libphonenumber knows.
SMS_ALLOWED_COUNTRIES = [c.upper() for c in env_list("SMS_ALLOWED_COUNTRIES")]
SMS_BLOCKED_COUNTRIES = [c.upper() for c in env_list("SMS_BLOCKED_COUNTRIES")]


# ============================================================
# WHATSAPP (phone OTP by WhatsApp - Meta WhatsApp Cloud API)
#
# Independent of SMS: Twilio credentials never enable WhatsApp, and SMS and
# e-mail keep working when WhatsApp is off. Off by default; with
# WHATSAPP_ENABLED=True but missing credentials WhatsApp reports itself
# unavailable (users are told to use SMS) instead of pretending to send.
#
# WHATSAPP_PROVIDER: meta (default) | console (development only: the code is
# printed in the runserver terminal, marked NOT DELIVERED). Tests use locmem.
# The access token stays on the server; the frontend only learns whether
# WhatsApp is available (GET /api/accounts/otp-channels/).
# ============================================================

WHATSAPP = {
    "ENABLED": True if RUNNING_TESTS else env_bool("WHATSAPP_ENABLED", False),
    "PROVIDER": ("locmem" if RUNNING_TESTS else env("WHATSAPP_PROVIDER", "meta")).lower(),
    "ACCESS_TOKEN": env("WHATSAPP_ACCESS_TOKEN", ""),
    "PHONE_NUMBER_ID": env("WHATSAPP_PHONE_NUMBER_ID", ""),
    "BUSINESS_ACCOUNT_ID": env("WHATSAPP_BUSINESS_ACCOUNT_ID", ""),
    "API_VERSION": env("WHATSAPP_API_VERSION", "") or "v21.0",
    "OTP_TEMPLATE_NAME": env("WHATSAPP_OTP_TEMPLATE_NAME", ""),
    "OTP_TEMPLATE_LANGUAGE": env("WHATSAPP_OTP_TEMPLATE_LANGUAGE", "") or "en_US",
    # Authentication templates normally have a "Copy code" button that takes
    # the code as a parameter; set False for a template without one.
    "OTP_TEMPLATE_HAS_BUTTON": env_bool("WHATSAPP_OTP_TEMPLATE_HAS_BUTTON", True),
}

if IS_PRODUCTION and WHATSAPP["ENABLED"] and WHATSAPP["PROVIDER"] in ("console", "locmem"):
    raise RuntimeError(
        "WHATSAPP_PROVIDER=console only logs codes and must not be used with "
        "DJANGO_ENV=production. Use WHATSAPP_PROVIDER=meta or WHATSAPP_ENABLED=False."
    )


# ============================================================
# MARKETPLACE CURRENCY
#
# Property prices are always stored and charged in INR. Other currencies
# are an optional, clearly-labelled *indicative* display conversion; stored
# prices are never modified.
#
# EXCHANGE_RATE_PROVIDER:
#   disabled          - INR only (default)
#   static            - fixed rates from EXCHANGE_RATES_STATIC,
#                       e.g. "USD=0.01198,EUR=0.01105,GBP=0.00942"
#                       (units of the currency per 1 INR)
#   openexchangerates - live rates; needs OPENEXCHANGERATES_APP_ID
# ============================================================

EXCHANGE_RATES = {
    "PROVIDER": env("EXCHANGE_RATE_PROVIDER", "disabled").lower(),
    "STATIC": env("EXCHANGE_RATES_STATIC", ""),
    "OPENEXCHANGERATES_APP_ID": env("OPENEXCHANGERATES_APP_ID", ""),
    "CACHE_SECONDS": env_int("EXCHANGE_RATE_CACHE_SECONDS", 6 * 60 * 60),
    "CURRENCIES": [
        c.upper() for c in env_list(
            "EXCHANGE_RATE_CURRENCIES",
            ["USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD", "SAR", "QAR", "KWD"],
        )
    ],
}


# ============================================================
# BACKGROUND JOBS
#
# The abandoned-membership-checkout reminder sweep can run in a daemon
# thread inside `runserver` (convenient in development). In production,
# leave this off and schedule the management commands instead:
#     python manage.py send_membership_reminders   (every 15 min)
#     python manage.py expire_subscriptions        (daily)
# ============================================================

MEMBERSHIP_REMINDER_SCHEDULER = env_bool("MEMBERSHIP_REMINDER_SCHEDULER", not IS_PRODUCTION)


# ============================================================
# PAYMENTS
#
# TEST/SANDBOX by default.  Switching to a live provider is purely an
# environment-variable change (see payments/providers/).
# ============================================================

PAYMENTS = {
    # "mock"     -> built-in sandbox, no real money (development / tests)
    # "razorpay" -> Razorpay REST API (needs RAZORPAY_* keys below)
    # "disabled" -> payments switched off: no credentials needed; every
    #               payment operation answers 503 "Payments are temporarily
    #               unavailable." (PAYMENT_MODE is then reported as
    #               "disabled"). Allowed in production.
    "PROVIDER": env("PAYMENT_PROVIDER", "mock").strip().lower(),
    "MODE": env("PAYMENT_MODE", "test").strip().lower(),
    "CURRENCY": env("PAYMENT_CURRENCY", "INR"),
    # Mock provider (development / automated tests).
    "MOCK_SECRET": env("PAYMENT_MOCK_SECRET", "homlyo-dev-mock-secret"),
    # Razorpay (filled in only when going live).
    "RAZORPAY_KEY_ID": env("RAZORPAY_KEY_ID", ""),
    "RAZORPAY_KEY_SECRET": env("RAZORPAY_KEY_SECRET", ""),
    "RAZORPAY_WEBHOOK_SECRET": env("RAZORPAY_WEBHOOK_SECRET", ""),
}

_PAYMENT_PROVIDERS = ("mock", "razorpay", "disabled")
if PAYMENTS["PROVIDER"] not in _PAYMENT_PROVIDERS:
    raise RuntimeError(
        f"Unknown PAYMENT_PROVIDER={PAYMENTS['PROVIDER']!r}: use one of "
        f"{', '.join(_PAYMENT_PROVIDERS)}."
    )
if PAYMENTS["PROVIDER"] == "disabled":
    # Nothing to configure; the mode always reads "disabled".
    PAYMENTS["MODE"] = "disabled"
elif PAYMENTS["MODE"] == "disabled":
    # A provider that can move money must not be labelled "disabled".
    raise RuntimeError(
        "PAYMENT_MODE=disabled requires PAYMENT_PROVIDER=disabled "
        f"(got PAYMENT_PROVIDER={PAYMENTS['PROVIDER']!r})."
    )

# The mock provider lets any signed-in user complete a payment for free and
# its webhook secret defaults to a public value - it must never run in
# production by accident. An explicit opt-in (e.g. a staging server) plus a
# private PAYMENT_MOCK_SECRET is required.
if IS_PRODUCTION and PAYMENTS["PROVIDER"] == "mock":
    if not env_bool("PAYMENT_ALLOW_MOCK_IN_PRODUCTION", False):
        raise RuntimeError(
            "PAYMENT_PROVIDER=mock is not allowed with DJANGO_ENV=production. Configure "
            "Razorpay, or set PAYMENT_ALLOW_MOCK_IN_PRODUCTION=True for a staging server."
        )
    if PAYMENTS["MOCK_SECRET"] == "homlyo-dev-mock-secret":
        raise RuntimeError("Set a private PAYMENT_MOCK_SECRET before using the mock provider here.")


# ============================================================
# LOGGING
#
# Structured, rotating logs.  A dedicated "homlyo.security" logger
# records auth / access / payment events.  Secrets are never logged.
# ============================================================

LOG_DIR = BASE_DIR / "logs"
LOG_DIR.mkdir(exist_ok=True)

LOG_LEVEL = env("DJANGO_LOG_LEVEL", "INFO").upper()

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": (
                "{asctime} {levelname} {name} "
                "pid={process:d} {message}"
            ),
            "style": "{",
        },
        "simple": {
            "format": "{levelname} {name} {message}",
            "style": "{",
        },
    },
    "filters": {
        "require_debug_false": {
            "()": "django.utils.log.RequireDebugFalse",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "simple",
        },
        "app_file": {
            "class": "logging.handlers.RotatingFileHandler",
            "filename": str(LOG_DIR / "homlyo.log"),
            "maxBytes": 5 * 1024 * 1024,
            "backupCount": 5,
            "formatter": "verbose",
            "encoding": "utf-8",
        },
        "security_file": {
            "class": "logging.handlers.RotatingFileHandler",
            "filename": str(LOG_DIR / "security.log"),
            "maxBytes": 5 * 1024 * 1024,
            "backupCount": 10,
            "formatter": "verbose",
            "encoding": "utf-8",
        },
        "mail_admins": {
            "class": "django.utils.log.AdminEmailHandler",
            "level": "ERROR",
            "filters": ["require_debug_false"],
        },
    },
    "root": {
        "handlers": ["console", "app_file"],
        "level": LOG_LEVEL,
    },
    "loggers": {
        "django": {
            "handlers": ["console", "app_file"],
            "level": "INFO",
            "propagate": False,
        },
        "django.request": {
            "handlers": ["console", "app_file", "mail_admins"],
            "level": "WARNING",
            "propagate": False,
        },
        "django.security": {
            "handlers": ["console", "security_file"],
            "level": "INFO",
            "propagate": False,
        },
        "homlyo": {
            "handlers": ["console", "app_file"],
            "level": LOG_LEVEL,
            "propagate": False,
        },
        "homlyo.security": {
            "handlers": ["console", "security_file"],
            "level": "INFO",
            "propagate": False,
        },
        # The development console SMS provider prints one-time codes; keep
        # them on the terminal only, never in the rotating log files.
        "homlyo.sms": {
            "handlers": ["console"],
            "level": "INFO",
            "propagate": False,
        },
    },
}
