# HOMLYO — Backend

Django REST Framework API for HOMLYO (SecureMyProperty). For the project overview, workflows and the complete application setup, see the [root README](../README.md).

---

## Contents

1. [Django setup](#django-setup)
2. [Dependencies](#dependencies)
3. [Project layout](#project-layout)
4. [Apps and modules](#apps-and-modules)
5. [Database configuration](#database-configuration)
6. [Migrations](#migrations)
7. [Environment configuration](#environment-configuration)
8. [API functionality](#api-functionality)
9. [Management commands](#management-commands)
10. [Logging](#logging)
11. [Backend testing](#backend-testing)
12. [Backend startup](#backend-startup)
13. [Troubleshooting](#troubleshooting)

---

## Django setup

- **Python:** 3.12
- **Settings module:** `config.settings` (all values come from environment variables)
- **WSGI / ASGI:** `config.wsgi:application`, `config.asgi:application`
- **Custom user model:** `accounts.User` (`AUTH_USER_MODEL = "accounts.User"`)
- **Authentication:** JWT (`rest_framework_simplejwt`), `Authorization: Bearer <access token>`
- **Default permission:** `IsAuthenticated`; public endpoints opt out explicitly
- **Parsers:** JSON, multipart and form
- **Renderers:** JSON (plus the browsable API outside production)
- **Pagination:** page-number, `API_PAGE_SIZE` per page (default 20) — responses look like `{count, next, previous, results}`
- **Throttling:** anonymous, per-user and scoped rate limits (disabled automatically while running tests)
- **Exception handler:** `config.exceptions.secure_exception_handler` — errors look like `{"detail": "…", "errors": {"field": ["…"]}}`; unexpected errors return an `error_id` and never a stack trace
- **Time zone:** UTC storage (`USE_TZ = True`)

## Dependencies

`requirements.txt` (runtime):

| Package | Purpose |
|---|---|
| Django 6.1 | Web framework |
| djangorestframework 3.18 | REST API |
| djangorestframework-simplejwt 5.5.1 + PyJWT | JWT authentication with token blacklist |
| django-cors-headers | CORS for the React origin |
| python-dotenv | Loads `backend/.env` |
| pillow | Image validation and AVIF/WebP variants |
| phonenumbers | International phone validation and E.164 normalisation |
| psycopg + psycopg-binary 3 | PostgreSQL driver |
| asgiref, sqlparse, tzdata | Django support packages |

The Razorpay, Twilio and exchange-rate integrations use the Python standard library — no SDKs are installed.

`requirements-prod.txt` (Linux production server) adds:

| Package | Purpose |
|---|---|
| gunicorn | WSGI application server (does not run on Windows) |
| redis | Client for `CACHE_URL=redis://…` (shared rate-limit counters) |
| argon2-cffi | Argon2 password hashing (used automatically when installed) |

## Project layout

```
backend/
├── manage.py
├── requirements.txt          runtime dependencies
├── requirements-prod.txt     + gunicorn, redis, argon2-cffi
├── .env.example              every supported variable, with safe placeholders
├── homlyo_schema.sql         SQLite schema reference (schema only, no records)
├── config/                   settings, root URLs, WSGI/ASGI, exception handler
├── accounts/                 users, OTP, auth, roles, SMS providers, middleware, checks
├── properties/               listings, documents, verification, images, Indian geography
├── security/                 plans, assessments, orders, visits
├── payments/                 transactions, webhooks, refunds, providers, checks
├── memberships/              plans, checkouts, entitlements, reminders
├── dashboard/                summary, profile, saved properties, notifications, enquiries
├── emails/                   e-mail service, events, templates, log, outbox
├── media/                    uploaded files (created at runtime, git-ignored)
└── logs/                     rotating log files (git-ignored)
```

## Apps and modules

| App | Key models | Responsibilities |
|---|---|---|
| `accounts` | `User`, `OTPVerification`, `PasswordResetToken`, `LoginAttempt` | Registration, e-mail and SMS OTP, login/logout, lockout per (e-mail, IP), password reset, e-mail change, phone change, roles and capabilities, throttle classes, client-IP and request-ID middleware (`RequestLogContextMiddleware` sets `X-Request-ID`), SMS provider abstraction (`accounts/sms/`), phone helpers (`phone.py`), deploy checks |
| `properties` | `Property`, `PropertyDocument` | Listing CRUD with image validation and AVIF/WebP variants (`images.py`), free-listing limit (`services.py`, 5 free listings), Indian state/UT normalisation (`india.py`), search and filters, public preview and location facets, exchange rates, private verification documents, verification state machine and 5-step timeline, contact-owner relay, media cleanup signals |
| `security` | `SecurityPlan`, `SecurityAssessment`, `SecurityOrder`, `SecurityVisit`, `SecurityVisitPhoto` | Protection plans, assessment requests and staff decisions, security orders, staff visit scheduling/reporting and private photos (`visits.py`), subscription expiry |
| `payments` | `PaymentTransaction`, `PaymentRefund`, `WebhookEvent` | Unified payment pipeline (`services.py`) for security orders and membership checkouts, signature and amount verification, webhooks with de-duplication, full-amount refunds (`refunds.py`), providers (`providers/mock.py`, `providers/razorpay.py`), deploy checks |
| `memberships` | `MembershipPlan`, `MembershipCheckout`, `UserMembership` | Plans, checkout and payment, activation/extension, cancellation, entitlements and queue priority, abandoned-checkout reminders |
| `dashboard` | `Notification`, `SavedProperty`, `Enquiry`; legacy `PropertySecurity`, `Inspection`, `SecurityOrder` | Dashboard summary, profile and password change, saved properties, notifications, public enquiries, orders view, `run_scheduler`, legacy protection endpoints |
| `emails` | `EmailLog`, `OutboundEmail` | Templated transactional e-mail (`service.py`, `events.py`, `templates/emails/`), delivery log, retry outbox with back-off |

### Roles

`User.role` is one of `user` (default), `legal_expert`, `security_executive`, `admin`. Roles are assigned in the Django admin. Django `is_staff` / superusers have admin-level access. `GET /api/accounts/me/` returns `capabilities` (`review_verification`, `manage_assessments`, `admin`). Superusers created with `createsuperuser` are verified, have the `admin` role and use their e-mail address as username.

## Database configuration

The engine is chosen in `config/settings.py` in this order:

1. `DATABASE_URL` with a `postgres://` / `postgresql://` scheme → PostgreSQL (`sslmode` from `DB_SSLMODE`, default `require`; `CONN_MAX_AGE` from `DB_CONN_MAX_AGE`, default 60).
2. `DB_NAME` set → discrete variables `DB_ENGINE` (default PostgreSQL), `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`.
3. Otherwise → SQLite file `backend/db.sqlite3`.

```ini
# PostgreSQL example (placeholders)
DATABASE_URL=postgres://<user>:<password>@<host>:5432/<database>
DB_SSLMODE=require
```

URL-encode special characters in the password. A `DATABASE_URL` that is not a PostgreSQL URL is ignored (reported by `check --deploy`).

**Schema reference:** `homlyo_schema.sql` is a schema-only SQLite dump of every table and index. Use it to review the structure; create real databases with migrations.

**Moving SQLite data to PostgreSQL (optional):**
```powershell
python manage.py dumpdata --natural-foreign --exclude contenttypes --exclude auth.permission -o data.json
# point the settings at PostgreSQL, then:
python manage.py migrate
python manage.py loaddata data.json
```
Uploaded files in `MEDIA_ROOT` must be copied separately.

## Migrations

Each app has a `migrations/` folder; migrations are the authoritative way to create and update the schema.

```powershell
python manage.py migrate                              # apply all migrations
python manage.py showmigrations                       # list applied / pending migrations
python manage.py makemigrations --check --dry-run     # confirm models and migrations match
```

After changing a model: `python manage.py makemigrations <app>` and commit the generated file. Back up the database before applying migrations to an existing deployment. In production, run `migrate` with a database role that owns the schema.

## Environment configuration

Configuration sources, highest priority first:

1. Real process environment variables (platform or secret manager)
2. The file named by `HOMLYO_ENV_FILE`, if set (start-up fails if it does not exist)
3. `backend/.env`

Create the local file with `Copy-Item .env.example .env` (PowerShell) or `cp .env.example .env`. `.env.example` documents every variable; a blank value means "use the built-in default". Comments must be on their own line. **Never commit `.env`.**

| Group | Variables | Defaults / notes |
|---|---|---|
| Core | `DJANGO_SECRET_KEY`, `DJANGO_ENV`, `DJANGO_DEBUG`, `DJANGO_LOG_LEVEL`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS` | Secret key optional in development (a throw-away key is generated per process), **required** in production. `DJANGO_ENV=development` by default |
| Database | `DATABASE_URL`, `DB_ENGINE`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_SSLMODE`, `DB_CONN_MAX_AGE` | SQLite when blank |
| Cache | `CACHE_URL`, `CACHE_KEY_PREFIX` | In-process memory when blank; `redis://` / `rediss://` for Redis |
| JWT | `JWT_ACCESS_MINUTES`, `JWT_REFRESH_DAYS`, `JWT_SIGNING_KEY` | 15 minutes, 1 day; signing key defaults to the secret key |
| CORS | `CORS_ALLOWED_ORIGINS`, `CORS_ALLOW_CREDENTIALS` | Development default: `http://localhost:5173`, `http://127.0.0.1:5173` |
| HTTPS / headers | `SECURE_SSL_REDIRECT`, `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE`, `SECURE_HSTS_SECONDS`, `SECURE_HSTS_INCLUDE_SUBDOMAINS`, `SECURE_HSTS_PRELOAD`, `USE_X_FORWARDED_PROTO`, `TRUSTED_PROXY_COUNT`, `SESSION_COOKIE_AGE` | Blank = on in production, off otherwise; `TRUSTED_PROXY_COUNT=1` |
| Uploads | `MEDIA_ROOT`, `DATA_UPLOAD_MAX_MEMORY_SIZE`, `FILE_UPLOAD_MAX_MEMORY_SIZE`, `API_PAGE_SIZE` | `backend/media`; 5 MB in-memory parsing; 20 per page |
| E-mail | `EMAIL_BACKEND`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USE_TLS`, `EMAIL_USE_SSL`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_TIMEOUT`, `DEFAULT_FROM_EMAIL`, `SERVER_EMAIL`, `EMAIL_ALLOW_CUSTOM_FROM`, `EMAIL_SUPPORT_ADDRESS`, `EMAIL_BRAND_NAME`, `EMAIL_DELIVERY`, `EMAIL_MAX_ATTEMPTS`, `FRONTEND_BASE_URL` | Backend auto-selected (SMTP when host/user/password are set, console otherwise in development); `EMAIL_USE_TLS` and `EMAIL_USE_SSL` are mutually exclusive; `EMAIL_DELIVERY=immediate_retry` |
| OTP / lockout | `OTP_LENGTH`, `OTP_TTL_SECONDS`, `OTP_MAX_ATTEMPTS`, `OTP_RESEND_COOLDOWN_SECONDS`, `LOGIN_MAX_FAILED_ATTEMPTS`, `LOGIN_FAILURE_WINDOW_SECONDS`, `LOGIN_LOCKOUT_SECONDS`, `PASSWORD_RESET_TTL_SECONDS`, `PASSWORD_MIN_LENGTH` | 6 digits, 300 s, 5 attempts, 60 s cooldown; 5 failures in 900 s → 900 s lockout; reset 900 s; password ≥ 10 |
| Throttles | `THROTTLE_ANON`, `THROTTLE_USER`, `THROTTLE_LOGIN`, `THROTTLE_REGISTER`, `THROTTLE_OTP`, `THROTTLE_OTP_RESEND`, `THROTTLE_SMS_SEND`, `THROTTLE_PASSWORD_RESET`, `THROTTLE_PAYMENT`, `THROTTLE_PAYMENT_WEBHOOK`, `THROTTLE_ENQUIRY`, `THROTTLE_CREATE_PROPERTY`, `THROTTLE_PROPERTY_CONTACT` | DRF rate strings such as `10/min` |
| Background jobs | `MEMBERSHIP_REMINDER_SCHEDULER` | On in development (thread inside `runserver`), off in production |
| Payments | `PAYMENT_PROVIDER`, `PAYMENT_MODE`, `PAYMENT_CURRENCY`, `PAYMENT_MOCK_SECRET`, `PAYMENT_ALLOW_MOCK_IN_PRODUCTION`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | `mock`, `test`, `INR` |
| SMS | `SMS_PROVIDER`, `SMS_SENDER_NAME`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`, `TWILIO_FROM_NUMBER`, `SMS_ALLOW_CONSOLE_IN_PRODUCTION`, `SMS_MAX_PER_NUMBER_PER_DAY`, `SMS_MAX_PER_USER_PER_DAY`, `SMS_ALLOWED_COUNTRIES`, `SMS_BLOCKED_COUNTRIES` | `console` in development, `disabled` in production; 5 per number and 8 per user per day |
| WhatsApp | `WHATSAPP_ENABLED`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_API_VERSION`, `WHATSAPP_OTP_TEMPLATE_NAME`, `WHATSAPP_OTP_TEMPLATE_LANGUAGE`, `WHATSAPP_OTP_TEMPLATE_HAS_BUTTON`, `WHATSAPP_PROVIDER` | Off; `v21.0`; `en_US`; button on; provider `meta` (`console` for development) |
| Display currency | `EXCHANGE_RATE_PROVIDER`, `EXCHANGE_RATES_STATIC`, `OPENEXCHANGERATES_APP_ID`, `EXCHANGE_RATE_CACHE_SECONDS`, `EXCHANGE_RATE_CURRENCIES` | `disabled`; `static` uses `CODE=rate` pairs (units per 1 INR); cache 6 hours |

**Production safety rails (start-up fails):** missing `DJANGO_SECRET_KEY`; `PAYMENT_PROVIDER=mock` without `PAYMENT_ALLOW_MOCK_IN_PRODUCTION=True` and a private `PAYMENT_MOCK_SECRET`; `SMS_PROVIDER=console` without `SMS_ALLOW_CONSOLE_IN_PRODUCTION=True`; `WHATSAPP_PROVIDER=console` with WhatsApp enabled; an invalid `EMAIL_DELIVERY`; both `EMAIL_USE_TLS` and `EMAIL_USE_SSL` enabled.

**Deploy checks (`python manage.py check --deploy`):** in addition to Django's own checks, HOMLYO reports sandbox payments, the public mock secret, missing Razorpay values (error), Razorpay test mode, a non-SMTP e-mail backend, a per-process cache, the in-process reminder scheduler, a localhost `FRONTEND_BASE_URL`, disabled or console SMS, missing Twilio values (error), WhatsApp enabled without its Meta values (error) or with the console provider, a missing Open Exchange Rates App ID, an ignored non-PostgreSQL `DATABASE_URL`, and the local SQLite database.

## API functionality

All endpoints are under `/api/` and exchange JSON (multipart for uploads). Lists are paginated.

**Non-API routes:** `/django-admin/` (Django admin; path from `DJANGO_ADMIN_URL` — `/admin/...` is reserved for the React Admin Dashboard), `/healthz/` (`{"status": "ok"}`), and — only when `DEBUG` is on — `/media/…` for public uploads (never `property_documents/` or `visit_photos/`).

### Accounts — `/api/accounts/`

| Endpoint | Purpose |
|---|---|
| `register/` | Create an account (name, e-mail, password, mobile number and country); sends the e-mail OTP |
| `verify-otp/`, `resend-otp/` | Confirm / resend the e-mail code |
| `verify-phone-otp/`, `resend-phone-otp/` | Confirm / resend the registration phone code; `resend-phone-otp/` takes `channel` = `sms` (default) or `whatsapp`, and `verify-otp/` takes `phone_channel` for the first phone code |
| `login/`, `logout/`, `token/refresh/` | JWT sign-in (e-mail + password), refresh-token blacklist, token refresh |
| `login/otp/request/`, `login/otp/verify/` | Mobile sign-in: a one-time code by SMS or WhatsApp to a **verified** number on an active, verified account; returns the same JWT pair and user as `login/`. Never creates an account; neutral responses (no enumeration) |
| `otp-channels/` | `{"sms": bool, "whatsapp": bool}` - which phone-code channels can deliver right now |
| `me/` | Current user with role and `capabilities` |
| `email-change/`, `email-change/confirm/` | Change the sign-in e-mail with an OTP sent to the new address |
| `phone/`, `phone/confirm/` | Verify or change the mobile number by SMS (signed in) |
| `password-reset/`, `password-reset/confirm/` | Request a reset link / set a new password with the token |

### Properties — `/api/properties/`

| Endpoint | Purpose |
|---|---|
| `properties/` | `GET` list (public), `POST` create (signed in; free-listing limit enforced) |
| `properties/{id}/` | `GET` / `PUT` / `PATCH` / `DELETE` (owner or admin for changes) |
| `properties/preview/` | Public, cached home-page preview |
| `properties/locations/` | Public states/UTs with counts and cities |
| `properties/exchange-rates/` | Public indicative exchange rates |
| `properties/{id}/documents/` | `GET` list / `POST` upload verification documents |
| `properties/{id}/documents/{doc_id}/review/` | `PATCH` per-document review (legal team) |
| `properties/{id}/verification/` | Verification status and timeline |
| `properties/{id}/submit/` | Submit or resubmit for verification |
| `properties/{id}/verify/` | Verification decision (legal team): `start_review`, `documents_received`, `request_correction`, `approve`, `reject` |
| `properties/{id}/contact/` | Send a message to the owner through the relay |
| `documents/{doc_id}/download/` | Stream a private document (owner or legal team) |

List filters: `mine=1`, `queue=verification` (legal team), `purpose`, `property_type`, `verification_status`, `state`, `city`, `locality`, `pincode`, `location`, `q` / `search`, `min_price`, `max_price`, `min_bedrooms`, `ordering` (`newest`, `oldest`, `price_asc`, `price_desc`), `page`.

Uploads: listing images JPG/JPEG/PNG/WEBP; documents PDF/JPG/JPEG/PNG/WEBP up to 10 MB, at most 20 per property.

### Security (Property Protection) — `/api/security/`

| Endpoint | Purpose |
|---|---|
| `plans/` | Protection plans |
| `eligible-properties/` | The user's properties that can be protected |
| `assessments/`, `assessments/{id}/` | Request and view assessments (owner) |
| `assessments/admin/`, `assessments/{id}/decision/` | Assessment queue and decisions (security team) |
| `orders/`, `orders/{order_id}/` | Security orders |
| `orders/{order_id}/payment/` | Sandbox payment for an order |
| `visits/` | The owner's security visits |
| `staff/orders/`, `staff/visits/` | Active orders and visit list (security team) |
| `orders/{order_id}/visits/` | `POST` schedule a visit (security team) |
| `visits/{id}/` | `PATCH` reschedule / complete with report / cancel / note (security team) |
| `visits/{id}/photos/` | `POST` upload private inspection photos (security team) |
| `visit-photos/{id}/download/` | Stream a private photo (owner or security team) |

### Payments — `/api/payments/`

| Endpoint | Purpose |
|---|---|
| `config/` | Active provider, mode, currency and publishable key ID (public values only) |
| `mine/` | The user's payment history (orders and memberships, with refund status) |
| `orders/{order_id}/initiate/` | Create a gateway payment for a security order |
| `orders/{order_id}/verify/` | Verify the gateway signature and amount, then activate |
| `orders/{order_id}/cancel/` | Cancel the user's unpaid order |
| `orders/{order_id}/sandbox-pay/` | Simulate success/failure (mock provider only) |
| `webhook/` | Signed gateway webhooks (`payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`) |
| `refunds/` | `GET` list / `POST` full refund (staff only; optional `Idempotency-Key` header) |

### Memberships — `/api/memberships/`

| Endpoint | Purpose |
|---|---|
| `plans/` | Membership plans |
| `my/` | The user's memberships and entitlements |
| `checkout/`, `checkout/{id}/` | Create / view checkouts |
| `checkout/{id}/initiate/`, `checkout/{id}/verify/` | Gateway payment for a membership |
| `checkout/{id}/payment/` | Sandbox payment |
| `checkout/{id}/cancel/`, `checkout/{id}/dismiss/` | Cancel a checkout / dismiss its reminder |

### Dashboard — `/api/dashboard/`

| Endpoint | Purpose |
|---|---|
| `summary/` | Summary across marketplace, verification and protection |
| `profile/` | `GET` / `PATCH` name and time zone (the mobile number is changed through `/api/accounts/phone/`) |
| `change-password/` | Change password |
| `saved-properties/`, `saved-properties/{id}/` | Save / remove properties |
| `notifications/`, `notifications/{id}/read/`, `notifications/read-all/` | Notifications |
| `enquiries/` | Public enquiry form |
| `orders/`, `orders/{id}/` | Security orders view |
| `security-plans/`, `my-security/`, `my-security/create/`, `my-security/{id}/`, `inspections/` | Legacy endpoints kept for compatibility; new code uses `/api/security/…` |

## WhatsApp OTP (Meta Cloud API)

Phone codes (registration verification and mobile sign-in) can be delivered by SMS (Twilio) or WhatsApp; the user chooses. Generating, hashing, expiring, attempt-limiting and checking a code is the same for both (`accounts/otp.py`); only delivery differs (`accounts/otp_channels.py` over `accounts/sms/` and `accounts/whatsapp/`). The daily caps per number and per user, the resend cooldown, the per-IP throttles and the country allow/deny lists apply to both channels together.

WhatsApp is **off by default** and independent of SMS. Set it up once in Meta:

1. **Meta Business account** (business.facebook.com), ideally business-verified - unverified businesses have low messaging limits.
2. **App** at developers.facebook.com (type *Business*) with the **WhatsApp** product added; this creates or links a **WhatsApp Business Account (WABA)** → `WHATSAPP_BUSINESS_ACCOUNT_ID`.
3. **Phone number** registered to the WABA (a number not already used by the WhatsApp apps), with a display name approved by Meta. Its **Phone number ID** (WhatsApp Manager → API setup) → `WHATSAPP_PHONE_NUMBER_ID`.
4. **Permanent access token**: Business settings → System users → add a system user, assign the app and the WABA, generate a token with `whatsapp_business_messaging` (and `whatsapp_business_management`) → `WHATSAPP_ACCESS_TOKEN`. The temporary 24-hour token from the API setup page is for trials only.
5. **Authentication template**: WhatsApp Manager → Message templates → category **Authentication**, "Copy code" button, the languages you need. Wait for approval → `WHATSAPP_OTP_TEMPLATE_NAME` and `WHATSAPP_OTP_TEMPLATE_LANGUAGE` (for example `en_US`). For a template without a button set `WHATSAPP_OTP_TEMPLATE_HAS_BUTTON=False`.
6. **Billing**: a payment method on the WABA (authentication conversations are charged per country).
7. Set `WHATSAPP_ENABLED=True` and the values above in the server's `.env`, restart, and run `python manage.py check --deploy` (error `homlyo.E102` lists anything missing).

Behaviour: with WhatsApp off, or on but missing a value, WhatsApp codes are refused as unavailable (`whatsapp_unavailable`) and the app offers SMS; nothing is reported as sent. A send counts as successful only when the Cloud API returns a message id - that means Meta **accepted** the message, not that the phone received it (delivery receipts need a webhook, not implemented). The token never leaves the server; logs keep only masked numbers and Meta's numeric error codes. For local development `WHATSAPP_PROVIDER=console` prints the code in the `runserver` terminal, marked `[DEV WHATSAPP - NOT DELIVERED]`; production refuses it.

**Mobile sign-in** (`login/otp/request/` → `login/otp/verify/`) only works for an account that is active and verified and whose number was itself proven by a code (`phone_verified`); older accounts that never verified their number sign in with e-mail and verify the number from Profile first. Responses are identical whether or not the number is registered; failures are locked out per (number, client IP) with the same `LOGIN_*` settings as e-mail sign-in.

## Management commands

| Command | Purpose |
|---|---|
| `seed_membership_plans` | Create/update the four membership plans (idempotent) |
| `seed_security_plans` | Create missing Basic/Standard/Premium plans (never overwrites; default prices are placeholders) |
| `send_membership_reminders` | Abandoned-checkout reminders and expiry of stale checkouts (every 15 minutes) |
| `send_queued_emails [--loop]` | Retry queued/failed e-mails with back-off (every minute, or as a worker) |
| `expire_subscriptions [--dry-run]` | Expire protection orders and memberships past their end date (daily) |
| `run_scheduler [--once]` | Run the three periodic jobs in one process (keep exactly one running) |
| `build_image_variants [--force]` | Generate AVIF/WebP variants for existing listing photos |
| `send_test_email --to <address>` / `--check-only` | Check SMTP connectivity / send a test e-mail (never prints the password) |
| `send_test_otp <email> [--create] [--show-code]` | Development: send a verification e-mail through the configured backend |
| `seed_user_data <email>` | Development: add demo listings, an order, a membership and notifications to an existing user (runs once per user) |

## Logging

- `logs/homlyo.log` — application log (rotating)
- `logs/security.log` — security audit log: logins, lockouts, payments, document downloads (rotating, e-mails and phone numbers masked)
- Development SMS codes are printed to the console only, never to log files.
- `DJANGO_LOG_LEVEL` controls the level (default `INFO`). Errors are e-mailed to Django `ADMINS` only when that setting is configured.

## Backend testing

From `backend/` with the virtual environment active:

```powershell
python manage.py check                                # system checks
python manage.py makemigrations --check --dry-run     # no missing migrations
python manage.py test                                 # full suite
python manage.py test accounts                        # one app
python manage.py test payments.test_refunds           # one module
```

Test modules live in each app (`tests.py` and `test_*.py`), covering authentication and hardening, international phone verification, roles, listings and verification, membership priority, assessments and visits, payments and refunds, the e-mail outbox and SMTP handling, the scheduler, the dashboard summary and an end-to-end API journey.

While tests run, the settings switch automatically to fast password hashing, disable throttling and use the in-memory `locmem` SMS provider. Razorpay and Twilio HTTP calls are stubbed; no test contacts an external service.

To run the suite against PostgreSQL, set `DATABASE_URL` (and `DB_SSLMODE=disable` for a local server without TLS) before `python manage.py test`.

## Backend startup

**First run (Windows PowerShell):**
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
python -c "from django.core.management.utils import get_random_secret_key as g; print(g())"
#   -> paste the value into DJANGO_SECRET_KEY in .env
python manage.py migrate
python manage.py seed_membership_plans
python manage.py seed_security_plans
python manage.py createsuperuser
python manage.py runserver
```

**Linux / macOS:**
```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python manage.py migrate
python manage.py seed_membership_plans
python manage.py seed_security_plans
python manage.py createsuperuser
python manage.py runserver
```

**Every later run:** activate the virtual environment and run `python manage.py runserver`. The API listens on http://127.0.0.1:8000.

**Production:** install `requirements-prod.txt`, set `DJANGO_ENV=production`, run `migrate`, `collectstatic --noinput` and `check --deploy`, then serve with `gunicorn config.wsgi:application`. See [Production deployment without Docker](../README.md#production-deployment-without-docker).

## Troubleshooting

| Problem | Fix |
|---|---|
| `Activate.ps1` is blocked | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| `ModuleNotFoundError` | Activate the virtual environment and reinstall `requirements.txt` |
| Users are logged out on every restart | Set `DJANGO_SECRET_KEY` in `.env` |
| `RuntimeError` at start-up | Read the message: production requires a secret key and refuses the mock payment / console SMS providers unless explicitly allowed; check `EMAIL_DELIVERY` and the TLS/SSL settings |
| CORS error in the browser | Add the frontend origin to `CORS_ALLOWED_ORIGINS` and restart |
| Verification codes not received locally | They are printed in the `runserver` terminal (console e-mail and SMS) |
| SMTP failures | `python manage.py send_test_email --check-only`; use a Gmail App Password for Gmail |
| `makemigrations --check` reports changes | Create and commit the missing migration |
