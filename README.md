# HOMLYO — SecureMyProperty

HOMLYO is a web platform where property owners **list**, **legally verify** and **physically protect** their real estate in one place, and where buyers and tenants can see which listings are legally verified and protected.

The repository is a monorepo:

| Folder | Contents | Details |
|---|---|---|
| `backend/` | Django REST Framework API | [Backend reference](#backend-reference) |
| `frontend/` | React + Vite single-page application | [Frontend reference](#frontend-reference) |
| `backend/homlyo_schema.sql` | SQLite schema reference (schema only, no records) | [Database overview](#database-overview) |
| `.github/workflows/ci.yml` | Continuous-integration workflow | [Testing](#testing) |

**Scope:** people can register and sign in from **any country** (international phone numbers stored in E.164, with e-mail **and** SMS verification). The property marketplace covers **India only** (states/union territories, cities, localities, 6-digit PIN codes) and all prices are stored and charged in **INR**, with an optional indicative conversion for visitors abroad.

Every external service (e-mail, SMS, payments, database, cache) has a safe local-development mode, so the whole application runs on one machine without any third-party account.

---

## Contents

1. [Project overview](#project-overview)
2. [Main features](#main-features)
3. [Technology stack](#technology-stack)
4. [System architecture](#system-architecture)
5. [Backend modules](#backend-modules)
6. [Frontend structure](#frontend-structure)
7. [Database overview](#database-overview)
8. [User roles and permissions](#user-roles-and-permissions)
9. [Authentication and verification workflows](#authentication-and-verification-workflows)
10. [Property listing and management workflows](#property-listing-and-management-workflows)
11. [Payments](#payments)
12. [E-mail and SMS](#e-mail-and-sms)
13. [Security features](#security-features)
14. [Environment variables](#environment-variables)
15. [Prerequisites](#prerequisites)
16. [Backend installation](#backend-installation)
17. [Frontend installation](#frontend-installation)
18. [Running the complete application](#running-the-complete-application)
19. [Testing](#testing)
20. [Management commands](#management-commands)
21. [Production deployment without Docker](#production-deployment-without-docker)
22. [Known limitations](#known-limitations)
23. [Troubleshooting](#troubleshooting)
24. [Backend reference](#backend-reference)
25. [Frontend reference](#frontend-reference)

---

## Project overview

Buying, renting or owning property involves three concerns that are usually handled by different people: **finding** a property, **trusting** that its ownership papers are genuine, and **protecting** it physically when the owner is not present. HOMLYO combines them into three services:

| Service | What it does | Main backend apps |
|---|---|---|
| **Property Marketplace** | Owners post properties for sale, rent or own use; listings are public immediately. 5 free listings per user, more with a membership. Search and filters, saved properties, contact-the-owner relay. | `properties`, `dashboard` |
| **Property Verification** | Optional legal check. Owners upload ownership, identity and tax documents (stored privately); the legal team reviews them and grants a **Legally Verified** badge. A 5-step progress timeline tracks the request. | `properties` |
| **Property Protection** ("Secure Property") | Owners request an on-site security assessment, buy a Basic / Standard / Premium protection plan and pay online; security visits and inspection reports are tracked. | `security`, `payments` |

**Memberships** (`memberships` app) bundle benefits across the three services: extra listings, priority in the legal-verification queue and priority in the protection-assessment queue.

## Main features

**Accounts**
- Registration from any country with an international phone input (country picker with flags, names and calling codes; India +91 by default). Numbers are validated with libphonenumber and stored in E.164; duplicates are detected across formats.
- Two required verifications: an e-mail OTP first, then an SMS OTP to the mobile number (sent only after the e-mail is proven). `email_verified` and `phone_verified` are tracked separately; sign-in is allowed only when both are complete.
- JWT sign-in with short-lived access tokens and rotating refresh tokens that are blacklisted on logout; new-sign-in alert e-mail.
- Password reset by e-mailed single-use link; password change; sign-in e-mail change verified by an OTP sent to the new address; phone-number change verified by an SMS OTP to the new number.
- Profile with name and display time zone; a per-device display-currency preference is kept in the browser.

**Property Marketplace**
- Create, edit and delete listings with image upload (type, size and content checks). Responsive AVIF/WebP variants are generated automatically.
- Property types: apartment, villa, house, plot, commercial. Purpose: sale, rent or use. Status: available, sold, rented.
- Indian state/union territory (validated and normalised), city, locality and 6-digit PIN code.
- Server-side search and filters (purpose, property type, verification status, state, city, locality, PIN code or PIN prefix, free text, price range, minimum bedrooms, ordering), paginated results.
- Public home-page preview and public location facets; saved properties; contact-the-owner relay (no contact details are exchanged).
- Free-listing limit (5) enforced on the server; a membership with marketplace coverage unlocks more.

**Property Verification**
- Private document upload (PDF, JPG, PNG, WEBP; maximum 10 MB each; maximum 20 per property), downloadable only by the owner and the legal team.
- Per-document review and verification decisions (`start_review`, `documents_received`, `request_correction`, `approve`, `reject`) validated against the current state; a reason is required for corrections and rejections.
- 5-step timeline: Verification Requested → Documents Received → Under Review by Legal Team → Additional Information Required → Legal Verification Completed.
- Only the **last 4 digits** of an Aadhaar number are accepted as an identity hint.
- E-mail and in-app notifications for each decision.

**Property Protection**
- Security plans (Basic / Standard / Premium), assessment requests and a security-team queue (schedule → start → complete with eligibility and a recommended plan, or cancel).
- Security orders with online payment, coverage start/end dates and automatic expiry.
- Security visits: the team schedules, reschedules, completes (with an inspection report) or cancels visits and uploads private photos; owners see visits, reports and photos on the *Inspections* page and the dashboard.

**Memberships** — four seeded plans (Marketplace Plus, Verification Pro, Protection Plus, HOMLYO All-Access), checkout and payment, activation and extension, cancellation, reminders for abandoned checkouts, expiry, and priority ordering in the staff queues for members.

**Dashboard** — summary across the three services, notifications (mark read / mark all read), profile, saved properties, orders, payment history (including refund status) and a public enquiry form on the home page.

**Regional display** — prices always in INR with an optional "≈" indicative conversion from a configurable exchange-rate provider; timestamps stored in UTC and shown in the user's chosen or browser time zone; inspection and visit slots shown in IST with the viewer's local time.

**Back office** — Django admin for all models (including bulk verification approve/reject, refund actions and the e-mail outbox) plus in-app staff screens: verification review queue (legal team), assessment queue and *Protection Visits* (security team).

**Reliability** — e-mail outbox with retry and back-off; a single `run_scheduler` process can run every periodic job; all periodic jobs are safe if two runs overlap.

## Technology stack

| Layer | Technology |
|---|---|
| Backend language | Python 3.12 |
| Web framework | Django 6.1, Django REST Framework 3.18 |
| Authentication | djangorestframework-simplejwt 5.5.1 (with token blacklist) |
| Other backend libraries | django-cors-headers, python-dotenv, Pillow, phonenumbers, psycopg 3 |
| Production extras | gunicorn, redis client, argon2-cffi (`backend/requirements-prod.txt`) |
| Database | SQLite (development default); PostgreSQL via `DATABASE_URL` or `DB_*` variables |
| Cache | In-process memory (development); Redis via `CACHE_URL` |
| Frontend | React 19, Vite 8, lucide-react icons, libphonenumber-js, country-flag-icons; plain CSS with design tokens |
| Frontend tests | Vitest + Testing Library + jsdom |
| Frontend lint | oxlint |
| E-mail | Django e-mail backends: console (development) or SMTP |
| SMS | Provider abstraction: `console`, `twilio`, `disabled` (and `locmem` for tests) |
| Payments | Provider abstraction: `mock` sandbox, `razorpay` (REST API via the Python standard library — no SDK) |
| CI | GitHub Actions |

## System architecture

```
Browser ──► React SPA (Vite) ──fetch + JWT──► Django REST API ──► SQLite / PostgreSQL
                │                                   │
                │ Razorpay Checkout (razorpay only) ├─► E-mail backend (console / SMTP) + outbox
                └───────────────────────────────────┤─► SMS provider (console / Twilio / disabled)
                                                    ├─► Payment provider (mock / Razorpay REST)
                                                    ├─► Exchange-rate provider (optional)
                                                    ├─► Cache (memory / Redis) for rate limits
                                                    ├─► MEDIA_ROOT (listing photos, private documents, visit photos)
                                                    └─► logs/homlyo.log, logs/security.log
```

- **Frontend:** a page switcher in `App.jsx`, synchronised with the browser URL (`/dashboard`, `/properties`, …) so refresh, back/forward and bookmarks work. Every page is a lazily loaded chunk. The API client adds the bearer token, refreshes it transparently on 401 and normalises errors.
- **Backend:** DRF views and viewsets, a service layer for payments and memberships, provider abstractions for payments and SMS, a central exception handler (no stack traces to clients), a request-ID middleware, and a dedicated security audit log.
- **Server authority:** business state (verification status, payment outcome, entitlements) is decided only by the server; the frontend uses roles only to decide which screens to show.

## Backend modules

| App | Responsibilities |
|---|---|
| `config` | Settings (all values from environment variables), root URLs, WSGI/ASGI, secure exception handler, health check `/healthz/` |
| `accounts` | Custom `User` model with roles, registration, e-mail and SMS OTP, JWT login/logout, lockout, password reset, e-mail and phone change, capabilities, throttles, client-IP and request-ID middleware, SMS providers (`accounts/sms/`), deploy checks |
| `properties` | Listings, image variants, Indian geography helpers, private verification documents, verification state machine and timeline, contact-owner relay, exchange rates, media cleanup |
| `security` | Security plans, assessments, security orders, security visits and private visit photos, subscription expiry |
| `payments` | Unified payment pipeline for security orders and membership checkouts, payment transactions, webhooks, refunds, providers (`mock`, `razorpay`), deploy checks |
| `memberships` | Membership plans, checkouts, active memberships, entitlements, abandoned-checkout reminders |
| `dashboard` | Dashboard summary, profile, change password, saved properties, notifications, public enquiries, orders view, scheduler command, and legacy protection endpoints kept for compatibility |
| `emails` | Templated transactional e-mail service, event helpers, delivery log (`EmailLog`) and retry outbox (`OutboundEmail`) |
| `chat` | Live chat with HOMLYO support and with property listers, and browser-to-browser voice calls |
| `marketplace` | Saved searches with alerts, callback requests, agent and builder profiles with document review, and the admin queues for these and for listing reports |
| `adminpanel` | Admin Dashboard API (no models of its own): users, listings, verifications, payments, enquiries, reports and system status |

See [Backend reference](#backend-reference) for the full API reference.

## Frontend structure

```
frontend/
├── index.html  package.json  vite.config.js  .oxlintrc.json  .env.example
├── public/                 favicon
└── src/
    ├── main.jsx            entry point
    ├── App.jsx             page switcher + URL sync, lazy-loaded pages
    ├── api/                API client (api.js) and one client per backend module; Razorpay checkout helper
    ├── auth/               AuthContext (session bootstrap, refresh, logout)
    ├── components/
    │   ├── auth/           Login, Register, VerifyOTP, ForgotPassword, ResetPassword
    │   ├── home/           public landing-page sections (hero, services, marketplace preview, enquiry form, …)
    │   ├── pages/          one folder per signed-in page
    │   ├── ui/             AppShell (sidebar), cards, badges, timeline, dialogs, PhoneInput, Price, …
    │   └── common/         Loader, ProtectedRoute, LoginRequiredModal, HeroPicture
    ├── hooks/  constants/  utils/  styles/  assets/
    └── test/               Vitest setup
```

Signed-in pages: Dashboard, Properties (marketplace), Property Details, Add/Edit Property, Saved Properties, Property Verification, Property Protection, Protection Plans, Order Review, Payment, Payment Success, Orders, Payments, Memberships, Membership Payment, Inspections, Notifications, Profile and — for the security team — Protection Visits. See [Frontend reference](#frontend-reference).

## Database overview

- **Engine:** SQLite file `backend/db.sqlite3` by default; PostgreSQL when `DATABASE_URL` (a `postgres://` URL) or the `DB_*` variables are set. The `psycopg` driver is already in `requirements.txt`.
- **Authoritative schema:** Django migrations in each app's `migrations/` folder. Create or update a database with `python manage.py migrate`.
- **Schema reference:** [`backend/homlyo_schema.sql`](backend/homlyo_schema.sql) is a schema-only SQLite dump (no records) of all tables and indexes. It is a reference for reviewing the structure; use migrations to create a working database.

Tables by module (36 application and framework tables):

| Module | Tables |
|---|---|
| Accounts & authentication | `accounts_user`, `accounts_otpverification`, `accounts_passwordresettoken`, `accounts_loginattempt`, `token_blacklist_outstandingtoken`, `token_blacklist_blacklistedtoken` |
| Marketplace & verification | `properties_property`, `properties_propertydocument`, `dashboard_savedproperty` |
| Property protection | `security_securityplan`, `security_securityassessment`, `security_securityorder`, `security_securityvisit`, `security_securityvisitphoto`; legacy: `dashboard_propertysecurity`, `dashboard_inspection`, `dashboard_securityorder` |
| Memberships | `memberships_membershipplan`, `memberships_membershipcheckout`, `memberships_usermembership` |
| Payments & refunds | `payments_paymenttransaction`, `payments_paymentrefund`, `payments_webhookevent` |
| Notifications, enquiries & e-mail | `dashboard_notification`, `dashboard_enquiry`, `emails_emaillog`, `emails_outboundemail` |
| Django framework | `auth_group`, `auth_permission`, `auth_group_permissions`, `accounts_user_groups`, `accounts_user_user_permissions`, `django_content_type`, `django_admin_log`, `django_session`, `django_migrations` |

## User roles and permissions

Roles are stored on `accounts.User.role` and assigned by administrators in the Admin Dashboard (`/admin/users`) or the Django admin (there is no self-service role change).

| Role | Can do |
|---|---|
| Visitor (no account) | Home page, public marketplace preview, enquiry form, register / sign in |
| `user` (default) | Everything for **their own** data: list properties, request verification, request assessments, buy plans and memberships, pay, notifications, profile |
| `legal_expert` | + read verification documents of any property, review documents and make verification decisions (verification review queue) |
| `security_executive` | + protection-assessment queue and decisions; schedule, complete and report security visits and upload inspection photos (*Protection Visits*) |
| `admin` (or Django `is_staff` / superuser) | All of the above, edit/delete any listing, Django admin at `/django-admin/` (`DJANGO_ADMIN_URL`), refunds |

`GET /api/accounts/me/` returns `capabilities` (`review_verification`, `manage_assessments`, `admin`) that the frontend uses to show staff screens. Every action is enforced again by the API; other users' resources return 404.

### Admin Dashboard (`/admin/...`)

A separate React Admin Dashboard lives at `/admin/dashboard`, `/admin/users`, `/admin/properties`, `/admin/verifications`, `/admin/payments`, `/admin/enquiries`, `/admin/reports` and `/admin/settings`, backed by `/api/admin/` (`backend/adminpanel/`, no models of its own).

- **Who can use it:** `is_active` **and** `is_verified` **and** (`is_superuser` **or** `role == "admin"`). Django `is_staff` alone does **not** qualify (it keeps its existing meaning everywhere else). `/api/accounts/me/` reports this as `can_access_admin_panel`; every `/api/admin/` request re-checks it against the database row loaded for that request's JWT — a role sent by the browser is never consulted.
- **Authentication:** the existing SimpleJWT login and rotating refresh tokens; no separate admin login.
- **Role management:** admins may assign `user`, `legal_expert` and `security_executive` and (de)activate ordinary accounts. Only a superuser may grant or remove `admin`, or change/deactivate another administrator. Self-changes are refused, and the last account that can use the Admin Dashboard can never be removed (row-locked transaction; see `adminpanel/services.py`). Deactivation blocks the user's tokens immediately and blacklists their refresh tokens.
- **Audit:** every admin change, sensitive record view, report export and every denied `/api/admin/` request (`event=admin_access outcome=denied`) is written to `logs/security.log`.
- **Data minimisation:** phone numbers are masked in lists; payment signatures, idempotency keys, raw gateway payloads and enquiry IPs are never returned.
- **Reuse:** verification decisions and refunds go through the existing `/api/properties/properties/{id}/verify/`, `.../documents/{id}/review/` and `/api/payments/refunds/` endpoints. Payment, e-mail and SMS configuration is read-only in the dashboard.
- The admin JavaScript is a separate lazily-loaded bundle, requested only after the server has confirmed admin access.

Superusers created with `createsuperuser` are created verified, with the `admin` role and username equal to the e-mail address, so they can sign in to the React app immediately.

## Authentication and verification workflows

**Registration (two-step verification)**
1. *Register* with name, e-mail, password, country and mobile number.
2. A 6-digit code is e-mailed (printed in the backend terminal in development) → enter it on *Verify OTP*.
3. An SMS code is then sent to the mobile number (printed in the backend terminal in development, marked `[DEV SMS - NOT DELIVERED]`) → enter it.
4. Sign in. Sign-in is refused until both the e-mail and the phone are verified.

Codes expire (default 5 minutes), have a resend cooldown and an attempt limit, and are stored only as keyed hashes. Responses on register, resend and reset are neutral so they do not reveal whether an account exists.

**Sign-in and session** — `POST /api/accounts/login/` returns an access token (default 15 minutes) and a refresh token (default 1 day). The frontend refreshes automatically; refresh tokens rotate and the old one is blacklisted. Logout blacklists the refresh token. Repeated failures lock the (e-mail, client IP) pair for a configurable period.

**Password reset** — request a link by e-mail → open `/reset-password?token=…` → set a new password. Tokens are single-use and expire (default 15 minutes).

**E-mail change** — a code is sent to the **new** address; the old address is notified after the change.

**Phone verification / change** — signed-in users verify or change their number from the Profile page with an SMS code sent to the new number.

## Property listing and management workflows

1. **List a property:** *Add Property* → the listing is live immediately (5 free listings; a membership with marketplace coverage unlocks more). Owners edit or delete their listings; admins can edit or delete any listing.
2. **Browse:** the marketplace supports search, filters, ordering and *Load more* pagination. Signed-in users can save properties and contact an owner through the relay.
3. **Verify a property:** *Property Verification* → upload documents → a legal expert or admin reviews them in the review queue → approve / request correction / reject. The owner is e-mailed and notified, and the timeline updates. After a correction request the owner re-uploads and resubmits. Verification members appear first in the queue.
4. **Protect a property:** *Property Protection* → choose an owned property → request an assessment → the security team schedules and completes it → choose a plan → *Order Review* → *Payment* → the order becomes **active** with start and end dates and expires automatically. Protection members appear first in the assessment queue.
5. **Security visits:** the security team schedules visits for active orders, reschedules, completes them with a report, or cancels; uploaded photos are private. Owners see them on *Inspections*.
6. **Memberships:** *Memberships* → choose a plan → pay → membership active. Abandoned checkouts receive reminders and expire.

## Payments

One server-authoritative pipeline handles security orders **and** membership checkouts:

`initiate → gateway checkout → verify signature + amount → capture → activate`

- Idempotent; a failed attempt leaves the order payable for a retry.
- Signed webhooks (`payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`) are de-duplicated and amount-checked; late success events never re-activate refunded or cancelled orders.
- **Refunds** (orders and memberships): staff-only `POST /api/payments/refunds/` and Django-admin actions; **full amount only** (partial refunds are rejected); `Idempotency-Key` header support; at most one active refund per payment; gateway failures are recorded and can be retried. A refunded membership loses only the refunded period.
- Payment history per user, including refund status.

**Providers**

| `PAYMENT_PROVIDER` | Behaviour |
|---|---|
| `mock` (default) | Built-in sandbox. The payment pages show *Simulate success / failure* buttons. **No money moves.** |
| `razorpay` | Razorpay Orders API + Razorpay Checkout in the browser; the server verifies the HMAC signature and amount. Requires `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. |

**Current test-mode limitations**
- The default configuration uses the `mock` sandbox; no real payment is collected.
- The Razorpay integration is covered by automated tests with the Razorpay HTTP calls stubbed. It has **not** been exercised against a real Razorpay account; run the full flow with Razorpay **test** keys (payment, failure and retry, webhook delivery, refund) before using live keys.
- `PAYMENT_MODE=live` is refused with a `rzp_test_` key, and a `rzp_live_` key is refused unless `PAYMENT_MODE=live`.
- With `DJANGO_ENV=production` the application refuses to start on the `mock` provider unless `PAYMENT_ALLOW_MOCK_IN_PRODUCTION=True` **and** a private `PAYMENT_MOCK_SECRET` are set (staging only).
- Webhooks require a public HTTPS URL, so they can only be configured once the API is hosted.
- Partial refunds, subscriptions/auto-renewal and invoices are not implemented.

## E-mail and SMS

**E-mail** (`backend/emails/`) is used for registration and e-mail-change codes, welcome, sign-in alerts, lockout notices, password reset and password/profile/e-mail change notices, verification decisions, contact-owner messages, assessment and visit updates, order/payment/refund receipts, membership activation, reminders and failures, and enquiry notifications to support.

| Setting | Behaviour |
|---|---|
| `EMAIL_BACKEND` blank (auto) | SMTP when `EMAIL_HOST`, `EMAIL_HOST_USER` and `EMAIL_HOST_PASSWORD` are all set; otherwise the console backend in development (SMTP in production) |
| `EMAIL_BACKEND=console` / `smtp` | Forces a backend |
| `EMAIL_DELIVERY=immediate_retry` (default) | Send during the request; failures go to the outbox and are retried with back-off by `send_queued_emails` |
| `EMAIL_DELIVERY=immediate` | Send during the request; failures are only logged |
| `EMAIL_DELIVERY=queue` | Never send in the request; a worker (`send_queued_emails --loop` or `run_scheduler`) must run |

Every send attempt is logged in `EmailLog`. Message bodies (which may contain codes) are kept in the outbox only while pending. With Gmail SMTP, the From address is set to the signed-in account unless `EMAIL_ALLOW_CUSTOM_FROM=True`. Verify the setup with `python manage.py send_test_email --to you@example.com`.

**SMS** (`backend/accounts/sms/`) is used for the phone-verification OTP.

| `SMS_PROVIDER` | Behaviour |
|---|---|
| `console` (development default) | Nothing is sent; the code is printed in the backend terminal, marked `[DEV SMS - NOT DELIVERED]`, and never written to log files |
| `twilio` | Real delivery; requires `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and either `TWILIO_MESSAGING_SERVICE_SID` or `TWILIO_FROM_NUMBER` |
| `disabled` (production default) | No SMS; users are told SMS verification is unavailable, so new registrations cannot complete the phone step |

`console` is refused when `DJANGO_ENV=production` unless `SMS_ALLOW_CONSOLE_IN_PRODUCTION=True` (staging only). Abuse controls: SMS only after e-mail proof, premium-rate/toll-free numbers refused, daily caps per number (`SMS_MAX_PER_NUMBER_PER_DAY`) and per user (`SMS_MAX_PER_USER_PER_DAY`), per-IP throttle (`THROTTLE_SMS_SEND`) and optional country allow/deny lists. Some countries (including India) require sender/template registration with the SMS provider before delivery works.

## Security features

- Secrets only from environment variables. Production refuses to start without `DJANGO_SECRET_KEY`, with the sandbox payment provider (unless explicitly allowed) or with the console SMS provider (unless explicitly allowed).
- `DJANGO_ENV=production` enables HTTPS redirect, secure session/CSRF cookies, HSTS and JSON-only API responses. Always on: `nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`, Cross-Origin-Opener-Policy.
- Password policy: minimum length (default 10), common-password, numeric-only and similarity checks; Argon2 hashing when `argon2-cffi` is installed.
- OTPs and reset tokens are generated with a cryptographic RNG, stored only as keyed hashes, single-use, and time- and attempt-limited; attempt counting is race-safe.
- Neutral responses on register / resend / reset; lockout per (e-mail, client IP); scoped rate limits on login, registration, OTP, password reset, payments, webhooks, enquiries, listing creation and owner contact. The client IP is taken from `X-Forwarded-For` counting `TRUSTED_PROXY_COUNT` from the right, so a client cannot spoof it.
- Object-level access checks on every owned resource (other users receive 404); roles enforced server-side.
- Verification documents, inspection photos and agent/builder documents are never public: random file names under `media/property_documents/`, `media/visit_photos/` and `media/professional_documents/`, streamed only to authorised users through authenticated endpoints; the development media server refuses all three folders.
- Upload validation for images and documents (extension, size and content).
- Only the last 4 digits of Aadhaar are accepted and stored.
- Phone numbers and e-mail addresses are masked in logs; listing-photo variants are re-encoded from pixels, so EXIF metadata (including GPS) is not copied into them.
- Payments: the browser never decides success; only the publishable key ID reaches the browser; webhooks require a valid signature and are de-duplicated; sensitive keys are stripped from stored gateway responses.
- Errors never include stack traces; each request gets an `X-Request-ID`; security events go to `backend/logs/security.log`.
- The production frontend build ships without source maps.

## Environment variables

Configuration is read from (highest priority first): real process environment variables, the file named by `HOMLYO_ENV_FILE` (if set), then `backend/.env`. `backend/.env.example` documents every supported variable with safe placeholders. **Never commit `.env` files.**

**Backend (`backend/.env`) — main groups (placeholders only):**

```ini
# Core
DJANGO_SECRET_KEY=<generate-a-random-secret>
DJANGO_ENV=development            # development | production
DJANGO_DEBUG=True                 # must be False in production
DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1
DJANGO_CSRF_TRUSTED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

# Database (blank = SQLite)
DATABASE_URL=                     # postgres://<user>:<password>@<host>:5432/<db>
DB_SSLMODE=                       # default: require
# Cache (blank = in-process memory)
CACHE_URL=                        # redis://<host>:6379/0

# E-mail
EMAIL_BACKEND=                    # blank = auto
EMAIL_HOST=<smtp-host>
EMAIL_HOST_USER=<smtp-user>
EMAIL_HOST_PASSWORD=<smtp-password>
DEFAULT_FROM_EMAIL=HOMLYO <no-reply@your-domain>
EMAIL_SUPPORT_ADDRESS=<support-address>
FRONTEND_BASE_URL=http://localhost:5173

# Payments
PAYMENT_PROVIDER=mock             # mock | razorpay
PAYMENT_MODE=test                 # test | live
PAYMENT_MOCK_SECRET=<random-string>
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=

# SMS
SMS_PROVIDER=                     # blank = console (dev) / disabled (production)
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_MESSAGING_SERVICE_SID=

# Optional display currency
EXCHANGE_RATE_PROVIDER=disabled   # disabled | static | openexchangerates
```

Other groups: JWT lifetimes and signing key, HTTPS/HSTS overrides, proxy settings (`USE_X_FORWARDED_PROTO`, `TRUSTED_PROXY_COUNT`), upload limits and `MEDIA_ROOT`, OTP/lockout tunables, throttle rates, background jobs (`MEMBERSHIP_REMINDER_SCHEDULER`) and SMS abuse limits. See [Backend: Environment configuration](#backend-environment-configuration) for the complete list.

**Frontend** — `VITE_API_BASE_URL` comes from `frontend/.env.development` (`npm run dev` → `http://127.0.0.1:8000`) or `frontend/.env.production` (`npm run build` → `https://api.homlyo.com`); a production build with a localhost URL fails. Everything in a `VITE_*` variable is bundled into public JavaScript: **never put secrets there**.

`.env` files, `db.sqlite3`, `media/` and `logs/` are excluded by `.gitignore`.

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Python | 3.12 | `python --version` |
| Node.js / npm | Node 20.19 or newer (CI uses Node 24) | required by Vite 8 |
| Git | any recent | optional for local runs |
| PowerShell (Windows) | 5.1 or 7 | the execution policy must allow `Activate.ps1` |

No database server, e-mail account, SMS account or payment account is needed for local development.

## Backend installation

Windows PowerShell, from the repository root:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
# If activation is blocked:  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned

python -m pip install -r requirements.txt
Copy-Item .env.example .env
# Generate a secret key and paste it into DJANGO_SECRET_KEY in .env:
python -c "from django.core.management.utils import get_random_secret_key as g; print(g())"

python manage.py migrate
python manage.py seed_membership_plans
python manage.py seed_security_plans
python manage.py createsuperuser
```

On Linux/macOS use `python3 -m venv venv`, `source venv/bin/activate` and `cp .env.example .env`. More detail: [Backend reference](#backend-reference).

## Frontend installation

```powershell
cd frontend
npm install
# no .env needed: .env.development points the dev server at http://127.0.0.1:8000
```

More detail: [Frontend reference](#frontend-reference).

## Running the complete application

Use **two terminals**.

**Terminal 1 — API**
```powershell
cd backend
.\venv\Scripts\Activate.ps1
python manage.py runserver
```

**Terminal 2 — React app**
```powershell
cd frontend
npm run dev
```

Open **http://localhost:5173**, register, and copy the e-mail code and then the SMS code from **Terminal 1** (the console e-mail and SMS providers print them there).

| URL | What |
|---|---|
| http://localhost:5173 | React app (Vite dev server) |
| http://127.0.0.1:8000/api/ | REST API (all endpoints are under `/api/…`) |
| http://127.0.0.1:8000/django-admin/ | Django admin (staff / superuser; path set by `DJANGO_ADMIN_URL`) |
| http://localhost:5173/admin/dashboard | React Admin Dashboard (admin role or superuser) |
| http://127.0.0.1:8000/healthz/ | Health check → `{"status": "ok"}` |

The backend must allow the frontend origin in `CORS_ALLOWED_ORIGINS` (development defaults include `http://localhost:5173` and `http://127.0.0.1:5173`).

## Testing

```powershell
# Backend (from backend\, venv active)
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test

# Frontend (from frontend\)
npm test          # Vitest, single run
npm run lint      # oxlint
npm run build     # production bundle in frontend\dist\
```

Backend tests cover authentication and lockout, international phone verification, roles and data isolation, listing limits, upload validation, the verification state machine, membership priority, assessments and visits, the payment pipeline, refunds, webhooks, the e-mail outbox, the scheduler and a cross-module journey through all roles. Tests never contact external services (Razorpay and Twilio HTTP calls are stubbed; e-mail uses the in-memory backend).

**CI:** `.github/workflows/ci.yml` runs on every push and pull request: backend check + migrations check + tests on SQLite, backend migrate + tests on a PostgreSQL 16 service, and frontend lint + test + build. It uses only throw-away CI values.

## Management commands

Run from `backend/` with the virtual environment active.

| Command | Purpose | Suggested schedule |
|---|---|---|
| `seed_membership_plans` | Create/update the 4 membership plans (idempotent) | setup |
| `seed_security_plans` | Create missing Basic/Standard/Premium protection plans (never overwrites admin edits; default prices are placeholders) | setup |
| `send_membership_reminders` | Abandoned-checkout reminders and expiry of stale checkouts | every 15 minutes |
| `send_queued_emails [--loop]` | Send queued/failed e-mails from the outbox with back-off | every minute (or `--loop` as a worker) |
| `expire_subscriptions [--dry-run]` | Expire protection orders and memberships past their end date and notify users | daily |
| `send_saved_search_alerts` | Notify members about new listings that match their saved searches, and send the daily/weekly e-mails | every hour |
| `run_scheduler [--once]` | One long-running process that runs the four periodic jobs above (alternative to cron) | keep exactly one running |
| `build_image_variants [--force]` | Create AVIF/WebP variants for existing listing photos | once, if needed |
| `send_test_email --to <address>` / `--check-only` | Verify SMTP connectivity and send a test message | testing e-mail |
| `send_test_otp <email> [--create]` | Development tool: send a verification e-mail through the configured backend | testing |
| `seed_user_data <email>` | Development tool: fill an existing user's dashboard with demo data | development only |
| `check --deploy` | Django and HOMLYO production checks (sandbox payments, console e-mail/SMS, local cache, localhost links, …) | before deploying |

In development the membership-reminder sweep also runs inside `runserver` (`MEMBERSHIP_REMINDER_SCHEDULER`, on by default outside production).

## Production deployment without Docker

The application has not been deployed by this repository; the following describes how to host it on a Linux server.

| Component | Built from | Runs as |
|---|---|---|
| REST API | `backend/` | `config.wsgi:application` under gunicorn behind a reverse proxy (e.g. nginx) |
| Web app | `frontend/` → `npm run build` → `frontend/dist/` | static files on any static host / CDN |
| Database | migrations | PostgreSQL (`DATABASE_URL`) |
| Cache | — | Redis (`CACHE_URL`), required with more than one worker |
| Media | `MEDIA_ROOT` | persistent, backed-up disk |
| Scheduled jobs | management commands | cron / systemd timers, or one `run_scheduler` process |

**Backend**
```bash
cd backend
python3.12 -m venv venv && . venv/bin/activate
pip install -r requirements-prod.txt
# configure environment variables (see below), then:
python manage.py migrate
python manage.py collectstatic --noinput
python manage.py seed_membership_plans
python manage.py seed_security_plans          # then set real prices in /django-admin/
python manage.py createsuperuser
python manage.py check --deploy
gunicorn config.wsgi:application --bind 127.0.0.1:8000 --workers 3 --timeout 60
```

Key production variables: `DJANGO_ENV=production`, `DJANGO_DEBUG=False`, a new `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS`, `FRONTEND_BASE_URL`, `USE_X_FORWARDED_PROTO=True` and `TRUSTED_PROXY_COUNT` when a proxy terminates TLS, `DATABASE_URL`, `CACHE_URL`, `MEDIA_ROOT`, `MEMBERSHIP_REMINDER_SCHEDULER=False`, SMTP settings, Razorpay settings and SMS settings. Store them in the host's secret manager or a server-side env file (`HOMLYO_ENV_FILE`) readable only by the application user. `SECURE_HSTS_PRELOAD` is on by default in production and is hard to undo — set it to `False` if the domain is not ready for browser preload lists.

**Reverse proxy rules**
- Serve `/static/` from `backend/staticfiles/`.
- **Never** serve `/media/property_documents/`, `/media/visit_photos/` or `/media/professional_documents/` directly (return 404); they are streamed by the API to authorised users.
- Other `/media/` files (listing photos) can be served and cached.
- Allow request bodies of at least ~12 MB (documents are up to 10 MB).
- Forward `Host`, `X-Forwarded-Proto` and `X-Forwarded-For`.
- **Admin routes:** `/admin/...` belongs to the React app (SPA fallback to `index.html`); Django's own admin is at `/django-admin/` (or your `DJANGO_ADMIN_URL`). Never route `/admin/` to Django.
  - **API on its own domain** (`VITE_API_BASE_URL=https://<api-domain>`): the API server needs no `/admin/` rule at all; the static host's SPA fallback already serves `/admin/...`.
  - **App and API on one domain:** build the frontend with an **empty** `VITE_API_BASE_URL=` (same-origin requests), send `/api/`, `/django-admin/` and `/healthz/` to gunicorn, serve `/static/` and public `/media/` from disk, and send everything else — including `/admin/...` — to `index.html`:

```nginx
# shared proxy headers (put in each proxied location or an include file)
#   proxy_set_header Host $host;
#   proxy_set_header X-Forwarded-Proto $scheme;
#   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
location /api/          { proxy_pass http://127.0.0.1:8000; }   # + headers above
location /django-admin/ { proxy_pass http://127.0.0.1:8000; }   # match DJANGO_ADMIN_URL; + headers
location /healthz/      { proxy_pass http://127.0.0.1:8000; }
location /static/       { alias /path/to/backend/staticfiles/; }
location ~ ^/media/(property_documents|visit_photos|professional_documents)/ { return 404; }   # private: API-only
location /media/        { alias /path/to/MEDIA_ROOT/; }
location /              { root /path/to/frontend/dist; try_files $uri /index.html; }  # includes /admin/...
```

**Scheduled jobs (cron example)**
```cron
* * * * *     cd /path/to/backend && venv/bin/python manage.py send_queued_emails
*/15 * * * *  cd /path/to/backend && venv/bin/python manage.py send_membership_reminders
15 2 * * *    cd /path/to/backend && venv/bin/python manage.py expire_subscriptions
5 * * * *     cd /path/to/backend && venv/bin/python manage.py send_saved_search_alerts
```
Or run exactly one `venv/bin/python manage.py run_scheduler` process instead.

**Razorpay webhook:** `https://<api-domain>/api/payments/webhook/`, events `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`, secret = `RAZORPAY_WEBHOOK_SECRET`.

**Frontend**
```bash
cd frontend
npm ci
echo "VITE_API_BASE_URL=https://<api-domain>" > .env.production   # baked in at build time
npm run build
```
Upload `dist/` and configure the static host with:
- **SPA fallback:** unknown paths return `index.html` (the app uses paths such as `/dashboard` and `/reset-password?token=…`).
- **Caching:** `assets/*` long-lived and immutable (hashed names); `index.html` `no-cache`.
- **Compression:** gzip and/or brotli.
- **Security headers:** see [Frontend security headers](#frontend-security-headers) below.

#### Frontend security headers

The repository contains **no production hosting configuration**, so these headers are **not deployed by the code** - they must be configured on whatever serves `frontend/dist/`. They are defined once in `frontend/security-headers.js`; `vite preview` already serves them (local check: `npm run build && npm run preview`, then inspect the response headers).

Print the exact values for your build (the API origin comes from `VITE_API_BASE_URL` in `frontend/.env.production`):

```bash
cd frontend
npm run security-headers            # HTTPS production values
```

For `VITE_API_BASE_URL=https://api.homlyo.com` this prints:

```text
Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-rddH/8V5i9NCd3TRQN8IogYrbBejj8H/oCwx0jgnSGA=' https://checkout.razorpay.com; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' blob: https://api.homlyo.com https://tile.openstreetmap.org; connect-src 'self' https://api.homlyo.com https://lumberjack.razorpay.com; frame-src https://api.razorpay.com https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: accelerometer=(), autoplay=(), camera=(), display-capture=(), geolocation=(self), gyroscope=(), magnetometer=(), microphone=(self), midi=(), usb=(), browsing-topics=(), payment=(self "https://api.razorpay.com")
X-Frame-Options: DENY
Cross-Origin-Opener-Policy: same-origin-allow-popups
Strict-Transport-Security: max-age=31536000; includeSubDomains
```

With the app and API on **one domain** (empty `VITE_API_BASE_URL=`) the API origin is simply `'self'`. Re-run the command whenever `VITE_API_BASE_URL` or `VITE_MAP_TILE_URL` changes.

**Maps:** HOMLYO uses no paid map provider and needs no map API key. It draws OpenStreetMap raster tiles from `https://tile.openstreetmap.org` with its own small viewer (`src/site/map/`) and always shows the required "© OpenStreetMap contributors" credit. Listers type the address themselves and place the pin by tapping or dragging it on the map, with "Use my location" (needs HTTPS), or by typing latitude and longitude; if the map or its images can't load, a message with "Try again" appears and the form keeps working. The public tile server is a donated, best-effort service governed by the [OSMF tile usage policy](https://operations.osmfoundation.org/policies/tiles/): it has no guaranteed capacity, may block heavy use without notice, and is not an unlimited commercial service. The viewer keeps within it: only the tiles on screen are requested, tile URLs carry no cache-busting so browsers reuse their cached copies (the server allows about a day plus a week of stale use), there is no prefetching or automatic refresh, a retry happens only when the user taps "Try again" or the browser comes back online, and the referrer policy sends the site origin. As traffic grows, plan for production-compatible tile hosting (your own tile server or a hosted service) and point `VITE_MAP_TILE_URL` at its `{z}/{x}/{y}` template before building; re-apply the headers above afterwards, and keep the attribution the tile source requires.

**Address search / reverse geocoding (not built):** there is no address autocomplete and the address is not filled in from the pin. These need a geocoding service; the public OpenStreetMap Nominatim server must not be used for them (its policy allows at most 1 request per second for the whole site and forbids autocomplete), and no paid provider is integrated.

Where to apply them:
- On **every response of the static app** (`index.html`, the SPA fallback and `assets/*`) - in nginx, `add_header ... always;` inside the `location /` block that serves `dist/`, **not** in `/api/`, `/django-admin/`, `/static/` or `/media/` (Django already sends its own `nosniff`, `Referrer-Policy`, frame denial, COOP and HSTS on API responses; adding the app's CSP there would duplicate or conflict). Other hosts: their headers file / response-headers rule for the site's static files.
- **HSTS only on the HTTPS production host** (never on `http://` or localhost). It matches the API's `SECURE_HSTS_SECONDS` (one year, include subdomains); add `; preload` only once the domain is ready for browser preload lists.
- **Roll out in two steps:** first send the CSP value under `Content-Security-Policy-Report-Only` and watch the browser console (or a report endpoint) during real use - in particular a Razorpay **test-mode** payment including a 3-D Secure card and UPI, and opening a verification **PDF** - then switch the header name to `Content-Security-Policy`.

Why each source is there: Razorpay Checkout's script (`checkout.razorpay.com`), its payment frame (`api.razorpay.com`) and its telemetry (`lumberjack.razorpay.com`); Google Fonts (`fonts.googleapis.com` CSS, `fonts.gstatic.com` files); the API origin for requests and listing photos; `blob:` for private documents and visit photos, which are fetched with the session and opened as blob URLs. The only inline script (Home hero image preload) is allowed by its hash, which does not change between builds. There is no `'unsafe-inline'` and no `'unsafe-eval'`. Razorpay's script tries to add inline styles to the page; they are refused without any visible effect on the checkout. `COOP: same-origin-allow-popups` (not `same-origin`) keeps bank 3-D Secure popups working. The Vite **dev server** sends no CSP (hot reload needs inline scripts).

**Post-deployment verification:** `/healthz/` returns `{"status":"ok"}`; registration e-mail and SMS arrive; the password-reset link opens the frontend; a private document URL under `/media/property_documents/` returns 404; a Razorpay **test-mode** payment, webhook and refund succeed; `run_scheduler --once` empties the e-mail outbox. Switch to `PAYMENT_MODE=live` only after these pass.

**Operations:** back up the database and `MEDIA_ROOT` regularly and test restores; ship `backend/logs/homlyo.log` and `backend/logs/security.log` to central logging; to update, pull the code, reinstall requirements, run `migrate` and `collectstatic`, restart gunicorn, and rebuild/upload the frontend.

**Windows servers:** gunicorn does not run on Windows. Use a Windows-compatible WSGI server (for example waitress — not included in the requirements) behind IIS or another reverse proxy, and Windows Task Scheduler for the jobs. Linux hosting is the recommended path.

## Known limitations

- Real e-mail, SMS and payment delivery require external accounts and credentials that are not part of this repository. With the production SMS default (`disabled`), new registrations cannot complete the phone-verification step until an SMS provider is configured.
- The Razorpay integration is tested only with stubbed HTTP calls.
- Partial refunds are intentionally not supported (full refunds only).
- File storage is local disk only (`MEDIA_ROOT`); object storage is not implemented.
- No hosted error-monitoring integration; errors are logged to `backend/logs/` and e-mailed to `ADMINS` only if that Django setting is configured.
- No browser end-to-end test suite; an API-level journey test covers all roles and services.
- JWTs are stored in the browser's `localStorage`.
- Property details in the React app require sign-in (the home page shows a public preview).
- Legacy endpoints under `/api/dashboard/` (`my-security/…`, `orders/`, `security-plans/`, `inspections/`) remain for compatibility; new code uses `/api/security/…`.
- No privacy-compliance claim (GDPR, DPDP Act or otherwise) is made; data-export/deletion workflows, consent records and retention jobs are not implemented and require legal review.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Activate.ps1 cannot be loaded` | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, then activate again |
| Everyone is logged out after restarting the API | Set a fixed `DJANGO_SECRET_KEY` in `backend/.env` (without it, development generates a new key per process) |
| Browser shows CORS errors | Add the exact frontend origin to `CORS_ALLOWED_ORIGINS` (and `DJANGO_CSRF_TRUSTED_ORIGINS`) and restart the API |
| Frontend calls the wrong API | Check `VITE_API_BASE_URL` in `frontend/.env` and restart `npm run dev` (Vite reads it at start-up / build time) |
| No verification e-mail arrives locally | Expected with the console backend — the e-mail (with the code) is printed in the `runserver` terminal |
| No SMS arrives locally | Expected with `SMS_PROVIDER=console` — look for `[DEV SMS - NOT DELIVERED]` in the `runserver` terminal |
| SMTP fails | Run `python manage.py send_test_email --check-only`; for Gmail use an App Password; `EMAIL_USE_TLS` and `EMAIL_USE_SSL` must not both be `True` |
| `RuntimeError` on start with `DJANGO_ENV=production` | Set `DJANGO_SECRET_KEY`, configure `PAYMENT_PROVIDER=razorpay` (or the staging opt-in) and do not use `SMS_PROVIDER=console` |
| `EMAIL_DELIVERY must be …` error | Use `immediate`, `immediate_retry` or `queue` |
| `HOMLYO_ENV_FILE points at … which does not exist` | Create that file from `backend/.env.example` or unset `HOMLYO_ENV_FILE` |
| Sign-in returns 403 for a new account | Finish both the e-mail and SMS verification steps |
| "Too many requests" / account locked | Wait for the throttle or lockout window to pass (tunable in `backend/.env`) |
| Refresh on a deep link returns 404 in production | Configure the SPA fallback to `index.html` on the static host |
| `npm test` reports worker start-up errors on the first run | Run it again |

---

## Backend reference

- [Django setup](#backend-django-setup)
- [Dependencies](#backend-dependencies)
- [Project layout](#backend-project-layout)
- [Apps and modules](#backend-apps-and-modules)
- [Database configuration](#backend-database-configuration)
- [Migrations](#backend-migrations)
- [Environment configuration](#backend-environment-configuration)
- [API functionality](#backend-api-functionality)
- [WhatsApp OTP (Meta Cloud API)](#backend-whatsapp-otp-meta-cloud-api)
- [Management commands](#backend-management-commands)
- [Logging](#backend-logging)
- [Backend testing](#backend-testing)
- [Backend startup](#backend-startup)
- [Troubleshooting](#backend-troubleshooting)

### Backend: Django setup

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

### Backend: Dependencies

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

### Backend: Project layout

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
├── chat/                     live chat and voice calls
├── marketplace/              saved searches, callbacks, agent/builder profiles
├── adminpanel/               Admin Dashboard API (no models)
├── media/                    uploaded files (created at runtime, git-ignored)
└── logs/                     rotating log files (git-ignored)
```

### Backend: Apps and modules

| App | Key models | Responsibilities |
|---|---|---|
| `accounts` | `User`, `OTPVerification`, `PasswordResetToken`, `LoginAttempt` | Registration, e-mail and SMS OTP, login/logout, lockout per (e-mail, IP), password reset, e-mail change, phone change, roles and capabilities, throttle classes, client-IP and request-ID middleware (`RequestLogContextMiddleware` sets `X-Request-ID`), SMS provider abstraction (`accounts/sms/`), phone helpers (`phone.py`), deploy checks |
| `properties` | `Property`, `PropertyDocument` | Listing CRUD with image validation and AVIF/WebP variants (`images.py`), free-listing limit (`services.py`, 5 free listings), Indian state/UT normalisation (`india.py`), search and filters, public preview and location facets, exchange rates, private verification documents, verification state machine and 5-step timeline, contact-owner relay, media cleanup signals |
| `security` | `SecurityPlan`, `SecurityAssessment`, `SecurityOrder`, `SecurityVisit`, `SecurityVisitPhoto` | Protection plans, assessment requests and staff decisions, security orders, staff visit scheduling/reporting and private photos (`visits.py`), subscription expiry |
| `payments` | `PaymentTransaction`, `PaymentRefund`, `WebhookEvent` | Unified payment pipeline (`services.py`) for security orders and membership checkouts, signature and amount verification, webhooks with de-duplication, full-amount refunds (`refunds.py`), providers (`providers/mock.py`, `providers/razorpay.py`), deploy checks |
| `memberships` | `MembershipPlan`, `MembershipCheckout`, `UserMembership` | Plans, checkout and payment, activation/extension, cancellation, entitlements and queue priority, abandoned-checkout reminders |
| `dashboard` | `Notification`, `SavedProperty`, `Enquiry`; legacy `PropertySecurity`, `Inspection`, `SecurityOrder` | Dashboard summary, profile and password change, saved properties, notifications, public enquiries, orders view, `run_scheduler`, legacy protection endpoints |
| `emails` | `EmailLog`, `OutboundEmail` | Templated transactional e-mail (`service.py`, `events.py`, `templates/emails/`), delivery log, retry outbox with back-off |
| `chat` | `Conversation`, `Message`, `Call` | Support and listing conversations, unread counts, blocking, voice-call signalling (WebRTC) |
| `marketplace` | `ProfessionalProfile`, `ProfessionalDocument`, `SavedSearch`, `CallbackRequest` | Saved searches with alerts, callback requests, agent and builder profiles with document review, and the admin queues for these and for listing reports |
| `adminpanel` | none | Admin Dashboard API, access control (`permissions.py`) and audited account management (`services.py`) |

#### Roles

`User.role` is one of `user` (default), `legal_expert`, `security_executive`, `admin`. Roles are assigned in the Django admin. Django `is_staff` / superusers have admin-level access. `GET /api/accounts/me/` returns `capabilities` (`review_verification`, `manage_assessments`, `admin`). Superusers created with `createsuperuser` are verified, have the `admin` role and use their e-mail address as username.

### Backend: Database configuration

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

### Backend: Migrations

Each app has a `migrations/` folder; migrations are the authoritative way to create and update the schema.

```powershell
python manage.py migrate                              # apply all migrations
python manage.py showmigrations                       # list applied / pending migrations
python manage.py makemigrations --check --dry-run     # confirm models and migrations match
```

After changing a model: `python manage.py makemigrations <app>` and commit the generated file. Back up the database before applying migrations to an existing deployment. In production, run `migrate` with a database role that owns the schema.

### Backend: Environment configuration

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
| Throttles | `THROTTLE_ANON`, `THROTTLE_USER`, `THROTTLE_LOGIN`, `THROTTLE_REGISTER`, `THROTTLE_OTP`, `THROTTLE_OTP_RESEND`, `THROTTLE_SMS_SEND`, `THROTTLE_PASSWORD_RESET`, `THROTTLE_PAYMENT`, `THROTTLE_PAYMENT_WEBHOOK`, `THROTTLE_ENQUIRY`, `THROTTLE_CREATE_PROPERTY`, `THROTTLE_PROPERTY_CONTACT`, `THROTTLE_ADMIN`, `THROTTLE_CHAT_POLL`, `THROTTLE_CHAT_SEND`, `THROTTLE_REPORT_LISTING`, `THROTTLE_SITE_VISIT`, `THROTTLE_CALLBACK`, `THROTTLE_PROFESSIONAL` | DRF rate strings such as `10/min` |
| Background jobs | `MEMBERSHIP_REMINDER_SCHEDULER` | On in development (thread inside `runserver`), off in production |
| Payments | `PAYMENT_PROVIDER`, `PAYMENT_MODE`, `PAYMENT_CURRENCY`, `PAYMENT_MOCK_SECRET`, `PAYMENT_ALLOW_MOCK_IN_PRODUCTION`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | `mock`, `test`, `INR` |
| SMS | `SMS_PROVIDER`, `SMS_SENDER_NAME`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`, `TWILIO_FROM_NUMBER`, `SMS_ALLOW_CONSOLE_IN_PRODUCTION`, `SMS_MAX_PER_NUMBER_PER_DAY`, `SMS_MAX_PER_USER_PER_DAY`, `SMS_ALLOWED_COUNTRIES`, `SMS_BLOCKED_COUNTRIES` | `console` in development, `disabled` in production; 5 per number and 8 per user per day |
| WhatsApp | `WHATSAPP_ENABLED`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_API_VERSION`, `WHATSAPP_OTP_TEMPLATE_NAME`, `WHATSAPP_OTP_TEMPLATE_LANGUAGE`, `WHATSAPP_OTP_TEMPLATE_HAS_BUTTON`, `WHATSAPP_PROVIDER` | Off; `v21.0`; `en_US`; button on; provider `meta` (`console` for development) |
| Voice calls | `WEBRTC_ICE_SERVERS` | JSON list of STUN/TURN servers; public Google STUN servers when blank |
| Display currency | `EXCHANGE_RATE_PROVIDER`, `EXCHANGE_RATES_STATIC`, `OPENEXCHANGERATES_APP_ID`, `EXCHANGE_RATE_CACHE_SECONDS`, `EXCHANGE_RATE_CURRENCIES` | `disabled`; `static` uses `CODE=rate` pairs (units per 1 INR); cache 6 hours |

**Production safety rails (start-up fails):** missing `DJANGO_SECRET_KEY`; `PAYMENT_PROVIDER=mock` without `PAYMENT_ALLOW_MOCK_IN_PRODUCTION=True` and a private `PAYMENT_MOCK_SECRET`; `SMS_PROVIDER=console` without `SMS_ALLOW_CONSOLE_IN_PRODUCTION=True`; `WHATSAPP_PROVIDER=console` with WhatsApp enabled; an invalid `EMAIL_DELIVERY`; both `EMAIL_USE_TLS` and `EMAIL_USE_SSL` enabled.

**Deploy checks (`python manage.py check --deploy`):** in addition to Django's own checks, HOMLYO reports sandbox payments, the public mock secret, missing Razorpay values (error), Razorpay test mode, a non-SMTP e-mail backend, a per-process cache, the in-process reminder scheduler, a localhost `FRONTEND_BASE_URL`, disabled or console SMS, missing Twilio values (error), WhatsApp enabled without its Meta values (error) or with the console provider, a missing Open Exchange Rates App ID, an ignored non-PostgreSQL `DATABASE_URL`, and the local SQLite database.

### Backend: API functionality

All endpoints are under `/api/` and exchange JSON (multipart for uploads). Lists are paginated.

**Non-API routes:** `/django-admin/` (Django admin; path from `DJANGO_ADMIN_URL` — `/admin/...` is reserved for the React Admin Dashboard), `/healthz/` (`{"status": "ok"}`), and — only when `DEBUG` is on — `/media/…` for public uploads (never `property_documents/`, `visit_photos/` or `professional_documents/`).

#### Accounts — `/api/accounts/`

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

#### Properties — `/api/properties/`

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

#### Security (Property Protection) — `/api/security/`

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

#### Payments — `/api/payments/`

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

#### Memberships — `/api/memberships/`

| Endpoint | Purpose |
|---|---|
| `plans/` | Membership plans |
| `my/` | The user's memberships and entitlements |
| `checkout/`, `checkout/{id}/` | Create / view checkouts |
| `checkout/{id}/initiate/`, `checkout/{id}/verify/` | Gateway payment for a membership |
| `checkout/{id}/payment/` | Sandbox payment |
| `checkout/{id}/cancel/`, `checkout/{id}/dismiss/` | Cancel a checkout / dismiss its reminder |

#### Dashboard — `/api/dashboard/`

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

#### Chat and voice calls — `/api/chat/`

REST with short polling. A conversation is either with HOMLYO support (`support`) or with the person who listed a property (`listing`); in listing chats neither side sees the other's e-mail or phone number. Members only reach conversations they are part of; anything else returns 404.

| Endpoint | Purpose |
|---|---|
| `conversations/` | `GET` own conversations (support team: `?scope=all`), `POST` start one (`message`, optional `subject` and `property`; add `with_lister: true` to write to the lister) |
| `conversations/{id}/` | View a conversation |
| `conversations/{id}/messages/` | `GET` messages (`?after=<id>` for new ones only), `POST` send (`body`, up to 2,000 characters) |
| `conversations/{id}/read/`, `conversations/unread/` | Mark as read / unread counts for the badge |
| `conversations/{id}/close/`, `conversations/{id}/reopen/` | Close / reopen |
| `conversations/{id}/assign/` | Support team only: `to` = `"me"` or `null` |
| `conversations/{id}/block/`, `conversations/{id}/unblock/` | Block / unblock (listing chats only) |
| `conversations/{id}/call/` | Start a voice call (`offer`) |
| `calls/incoming/`, `calls/{id}/` | Calls ringing for the user / state of one call |
| `calls/{id}/answer/`, `calls/{id}/decline/`, `calls/{id}/end/` | Answer (`answer`), decline or end a call |
| `calls/ice-servers/` | STUN/TURN servers for the browser |

Voice calls are audio-only WebRTC. The API only exchanges the connection details; audio never passes through the Django server and is never recorded. Networks that block direct audio need a TURN server in `WEBRTC_ICE_SERVERS`.

#### Marketplace services — `/api/marketplace/`

| Endpoint | Purpose |
|---|---|
| `saved-searches/`, `saved-searches/{id}/` | List / create / change / delete saved searches (up to 20 per user), with in-app alerts and an optional daily or weekly e-mail |
| `saved-searches/{id}/seen/` | Reset the "new since" marker |
| `callbacks/`, `callbacks/{id}/cancel/` | List / request a callback from the HOMLYO team (up to 3 active) / cancel one |
| `professional/` | `GET` / `POST` / `PATCH` the user's own agent or builder profile; changing the type, name, company or RERA number sends it back for review |
| `professional/documents/`, `professional/documents/{doc_id}/` | Upload (up to 10) / delete supporting documents |
| `professional/documents/{doc_id}/download/` | Private download (applicant or platform admin) |
| `professionals/{id}/` | Public profile of a **verified** agent or builder |
| `admin/professionals/`, `admin/professionals/{id}/` | Admin: list / view, and `POST` a review (`verify`, `request_changes`, `reject`) |
| `admin/listing-reports/`, `admin/listing-reports/{id}/` | Admin: list reports, `PATCH` the status, `POST` an action on the listing (`hold`, `ask_owner`, `release`) |
| `admin/callbacks/`, `admin/callbacks/{id}/` | Admin: list / update callback requests |

#### Admin Dashboard — `/api/admin/`

Every endpoint requires a platform administrator; see [Admin Dashboard](#admin-dashboard-admin) for the access rules.

| Endpoint | Purpose |
|---|---|
| `me/`, `overview/` | Admin access check / overview figures |
| `users/`, `users/{id}/` | List / view users; `PATCH` role or active state |
| `properties/`, `properties/{id}/` | List / view listings; `PATCH` status, `DELETE` |
| `verifications/properties/`, `verifications/owners/` | Property verification queue / owner verification |
| `payments/transactions/`, `payments/transactions/{id}/` | Payment transactions (read-only) |
| `enquiries/`, `enquiries/{id}/` | List / view enquiries; `PATCH` status |
| `reports/`, `reports/export/` | Report for a date range (`from`, `to`; default 30 days) / the daily series as CSV |
| `system/` | Read-only system and configuration status |

### Backend: WhatsApp OTP (Meta Cloud API)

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

### Backend: Management commands

| Command | Purpose |
|---|---|
| `seed_membership_plans` | Create/update the four membership plans (idempotent) |
| `seed_security_plans` | Create missing Basic/Standard/Premium plans (never overwrites; default prices are placeholders) |
| `send_membership_reminders` | Abandoned-checkout reminders and expiry of stale checkouts (every 15 minutes) |
| `send_queued_emails [--loop]` | Retry queued/failed e-mails with back-off (every minute, or as a worker) |
| `expire_subscriptions [--dry-run]` | Expire protection orders and memberships past their end date (daily) |
| `send_saved_search_alerts` | Saved-search notifications and daily/weekly e-mails (every hour) |
| `run_scheduler [--once]` | Run the four periodic jobs in one process (keep exactly one running) |
| `build_image_variants [--force]` | Generate AVIF/WebP variants for existing listing photos |
| `send_test_email --to <address>` / `--check-only` | Check SMTP connectivity / send a test e-mail (never prints the password) |
| `send_test_otp <email> [--create] [--show-code]` | Development: send a verification e-mail through the configured backend |
| `seed_user_data <email>` | Development: add demo listings, an order, a membership and notifications to an existing user (runs once per user) |

### Backend: Logging

- `logs/homlyo.log` — application log (rotating)
- `logs/security.log` — security audit log: logins, lockouts, payments, document downloads (rotating, e-mails and phone numbers masked)
- Development SMS codes are printed to the console only, never to log files.
- `DJANGO_LOG_LEVEL` controls the level (default `INFO`). Errors are e-mailed to Django `ADMINS` only when that setting is configured.

### Backend testing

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

### Backend startup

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

**Production:** install `requirements-prod.txt`, set `DJANGO_ENV=production`, run `migrate`, `collectstatic --noinput` and `check --deploy`, then serve with `gunicorn config.wsgi:application`. See [Production deployment without Docker](#production-deployment-without-docker).

### Backend: Troubleshooting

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

---

## Frontend reference

- [React / Vite setup](#frontend-react--vite-setup)
- [Dependencies](#frontend-dependencies)
- [Project structure](#frontend-project-structure)
- [Navigation and pages](#frontend-navigation-and-pages)
- [Components](#frontend-components)
- [API integration](#frontend-api-integration)
- [Environment configuration](#frontend-environment-configuration)
- [Testing and linting](#frontend-testing-and-linting)
- [Production build](#frontend-production-build)
- [Frontend startup](#frontend-startup)
- [Troubleshooting](#frontend-troubleshooting)

### Frontend: React / Vite setup

- **React 19** with function components and hooks; ES modules (`"type": "module"`).
- **Vite 8** with `@vitejs/plugin-react` (`vite.config.js`).
- Production builds ship **without source maps** (`build.sourcemap: false`).
- Vitest is configured in the same `vite.config.js` (`jsdom` environment, global test APIs, `src/test/setup.js`, CSS disabled, `threads` pool).
- Styling is plain CSS with design tokens (`src/styles/tokens.css`) plus per-page stylesheets; icons come from `lucide-react`.
- Requires Node.js 20.19 or newer (CI uses Node 24).

**npm scripts** (`package.json`):

| Script | Command | Purpose |
|---|---|---|
| `npm run dev` | `vite` | Development server at http://localhost:5173 |
| `npm run build` | `vite build` | Production bundle in `dist/` |
| `npm run preview` | `vite preview` | Serve the built bundle locally |
| `npm test` | `vitest run` | Run the test suite once |
| `npm run lint` | `oxlint` | Lint the source |

### Frontend: Dependencies

| Package | Purpose |
|---|---|
| `react`, `react-dom` | UI library |
| `lucide-react` | Icons |
| `libphonenumber-js` | International phone parsing/validation (same metadata as the backend's `phonenumbers`) |
| `country-flag-icons` | Country flags in the phone-number picker |

Development: `vite`, `@vitejs/plugin-react`, `vitest`, `@testing-library/react`, `jsdom`, `oxlint`, `@types/react`, `@types/react-dom`.

Install exact versions from the lock file with `npm ci` (CI and production) or `npm install` (development).

### Frontend: Project structure

```
frontend/
├── index.html              HTML entry
├── package.json            scripts and dependencies
├── package-lock.json       locked dependency tree
├── vite.config.js          Vite + Vitest configuration
├── .oxlintrc.json          oxlint rules (react, oxc plugins)
├── .env.development        dev API URL (http://127.0.0.1:8000)
├── .env.production         production API URL (https://api.homlyo.com)
├── .env.example            notes on local overrides
├── public/                 static files copied as-is (favicon)
└── src/
    ├── main.jsx            React entry point
    ├── App.jsx             page switcher, URL sync, lazy-loaded pages
    ├── App.css, index.css
    ├── api/                API client and per-module clients
    ├── auth/               AuthContext (session bootstrap, refresh, logout)
    ├── components/
    │   ├── auth/           AuthShell, Login, Register, VerifyOTP, ForgotPassword, ResetPassword
    │   ├── home/           public landing-page sections
    │   ├── pages/          one folder per signed-in page
    │   ├── ui/             shared UI building blocks
    │   └── common/         Loader, ProtectedRoute, LoginRequiredModal, HeroPicture
    ├── hooks/              useRequireAuth, useDisplayCurrency, useCountUp, useScrollReveal
    ├── constants/          india.js (states/UTs), serviceNames.js
    ├── utils/              constants, storage, auth, format, phone, preferences, apiErrors
    ├── styles/             tokens, global, app, animations
    ├── assets/             hero images (JPEG, AVIF, WebP)
    └── test/setup.js       Vitest setup (cleanup, storage reset, mock restore)
```

### Frontend: Navigation and pages

`App.jsx` is a small page switcher synchronised with the browser URL: each page key maps to a path (`home` is `/`, otherwise `/<key>`), so refresh, back/forward and bookmarks work. Unknown paths fall back to the home page, and any URL containing `token=` opens the reset-password page. Every page except Home and Login is lazy-loaded as its own chunk.

**Public pages:** `home`, `login`, `register`, `verify-otp`, `forgot-password`, `reset-password`. Signed-in users are redirected from `home`, `login` and `register` to the dashboard.

**Signed-in pages:**

| Path | Page | Purpose |
|---|---|---|
| `/dashboard` | Dashboard | Summary of the three services; staff see the assessment queue |
| `/properties` | Properties | Marketplace search, filters, ordering, *Load more* |
| `/property-details` | PropertyDetails | Listing details, save, contact owner |
| `/add-property`, `/edit-property` | AddProperty | Create or edit a listing |
| `/saved-properties` | SavedProperties | Saved listings |
| `/verification` | Verification | Document upload, timeline, resubmission; review queue for the legal team |
| `/security` | PropertySecurity | Property Protection: request assessments, view protection status |
| `/security-plans` | SecurityPlans | Protection plans |
| `/order-review` | OrderReview | Confirm a protection order |
| `/payment` | Payment | Pay a protection order (sandbox buttons or Razorpay Checkout) |
| `/payment-success` | PaymentSuccess | Payment confirmation |
| `/orders` | Orders | Protection orders |
| `/payments` | Payments | Payment history with refund status |
| `/memberships` | Memberships | Membership plans and current membership |
| `/membership-payment` | MembershipPayment | Pay a membership checkout |
| `/inspections` | Inspections | Owner's security visits, reports and photos |
| `/notifications` | Notifications | Notifications, mark read / mark all read |
| `/profile` | Profile | Name, time zone, display currency, password, e-mail and phone change |
| `/staff-visits` | StaffVisits | *Protection Visits* — security team schedules and completes visits |

The sidebar (`ui/AppShell.jsx`) shows back-office entries only when `/api/accounts/me/` reports the matching capability; the API enforces every permission independently.

### Frontend: Components

| Folder | Contents |
|---|---|
| `components/auth/` | Login, Register (with international phone input), VerifyOTP (e-mail step, then SMS step), ForgotPassword, ResetPassword, shared `AuthShell` |
| `components/home/` | Landing page: navbar, hero, trust bar, services, how-it-works, stats, marketplace preview, enquiry form, final call to action, footer |
| `components/pages/` | One folder per page listed above (plus `Dashboard/AdminAssessmentQueue.jsx`, `Payment/PaymentModeBanner.jsx`, `Profile/PhoneSection.jsx` and `Profile/PreferencesCard.jsx`) |
| `components/ui/` | `AppShell` (sidebar layout), `Card`, `Badge`, `StatusBadge`, `ConfirmDialog`, `States` (loading/empty/error), `PropertyCard`, `PropertyImage` (responsive AVIF/WebP), `Price` (INR with optional indicative conversion), `AppointmentTime` (IST + local time), `VerificationTimeline`, `PhoneInput` (country picker with flags) |
| `components/common/` | `Loader`, `ProtectedRoute`, `LoginRequiredModal`, `HeroPicture` |

### Frontend: API integration

**Core client — `src/api/api.js`**
- Base URL from `VITE_API_BASE_URL` (see below).
- `apiGet`, `apiPost`, `apiPut`, `apiPatch`, `apiDelete`, `apiRequest`, `apiGetAllPages`, `fetchAuthedBlobUrl` (for private documents and photos).
- Adds `Authorization: Bearer <access token>`; on a 401 it refreshes the token once through `/api/accounts/token/refresh/` and retries. If the session cannot be recovered it dispatches a logout event that `AuthContext` handles.
- Normalises backend errors (`{"detail": …, "errors": {…}}`) for display (`utils/apiErrors.js`).

**Per-module clients**

| File | Backend area |
|---|---|
| `authApi.js` | `/api/accounts/` — register, e-mail and SMS OTP, login/logout, me, password reset, e-mail and phone change |
| `propertyApi.js` | `/api/properties/` — listings, preview, locations, documents, verification, contact owner |
| `securityApi.js` | `/api/security/` — plans, eligible properties, assessments and decisions |
| `orderApi.js` | Security plans and orders |
| `visitApi.js` | Owner visits; staff orders, visit scheduling/updates and photo upload/download |
| `paymentApi.js` | `/api/payments/` — config, initiate, verify, cancel, sandbox payment, history |
| `membershipApi.js` | `/api/memberships/` — plans, membership, checkout, payment, cancel, dismiss |
| `dashboardApi.js` | `/api/dashboard/summary/` |
| `notificationApi.js` | Notifications |
| `contactApi.js` | Public enquiry form |
| `gatewayCheckout.js` | Loads `https://checkout.razorpay.com/v1/checkout.js` and opens Razorpay Checkout only when `/api/payments/config/` reports the Razorpay provider; otherwise the sandbox buttons are used |

**Session storage** — `AuthContext` bootstraps the session from `localStorage` (access/refresh tokens and non-sensitive display data such as name and role) and refreshes it from `/api/accounts/me/`. Storage access is wrapped in `utils/storage.js` so the app keeps working when browser storage is unavailable. Display preferences (time zone, display currency) are stored per device in `utils/preferences.js`.

### Frontend: Environment configuration

The API URL is chosen per Vite mode by committed files (public URLs, no secrets):

| File | Used by | `VITE_API_BASE_URL` |
|---|---|---|
| `.env.development` | `npm run dev` | `http://127.0.0.1:8000` |
| `.env.production` | `npm run build`, `npm run preview` | `https://api.homlyo.com` |

- Machine-specific overrides go in git-ignored `.env.development.local` / `.env.production.local`. Real shell environment variables override all files (useful on a CI/deploy host).
- Do **not** set `VITE_API_BASE_URL` in plain `.env`: Vite loads it in every mode.
- `npm run build` **fails** if the production URL is localhost/127.x or not `https://` (`api-base-url.js`). An explicitly **empty** value means "same origin" (a web server that serves the app and proxies `/api/` to Django). If unset, the code falls back to `https://api.homlyo.com`, never localhost.
- Only `VITE_*` variables are exposed, and they are **bundled into public JavaScript** — never put secrets (API keys, payment secret keys) in any frontend `.env` file.
- The value is read when the dev server starts or when the bundle is built; restart `npm run dev` or rebuild after changing it.
- The backend must list the frontend origin in `CORS_ALLOWED_ORIGINS`.

### Frontend: Testing and linting

```powershell
npm test          # Vitest, single run
npm run lint      # oxlint
```

Tests sit next to the code they cover (`*.test.js` / `*.test.jsx`): API client and Razorpay checkout helper, authentication context, international registration and phone input, Home, Dashboard, Properties, Verification, Property Protection, Payment, Payments and Staff Visits pages, the verification timeline, and formatting utilities. They run in jsdom with Testing Library; `src/test/setup.js` cleans up the DOM, clears storage and restores mocks after each test.

Run a single file with `npx vitest run src/utils/format.test.js`, or watch mode with `npx vitest`.

Lint rules (`.oxlintrc.json`): `react/rules-of-hooks` (error) and `react/only-export-components` (warning), with the `react` and `oxc` plugins.

### Frontend: Production build

```powershell
npm ci
npm run build        # -> dist/, API URL from .env.production
npm run preview      # optional local check of dist/
```

Deploy the contents of `dist/` to any static host or CDN and configure:

- **SPA fallback:** every unknown path must return `index.html` (the app uses paths such as `/dashboard`, `/admin/users` and `/reset-password?token=…`). nginx: `try_files $uri /index.html;`. Do **not** proxy `/admin/` to Django — Django's admin is at `/django-admin/`.
- **Caching:** files under `assets/` have hashed names and can be cached long-term (`immutable`); serve `index.html` with `no-cache`.
- **Compression:** enable gzip and/or brotli for `.js`, `.css`, `.svg` and `.html`.
- **Security headers:** a Content-Security-Policy that allows the API origin and, when Razorpay is used, `https://checkout.razorpay.com` (script) and `https://api.razorpay.com` (frames/connect); also `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options` and HSTS. Start with `Content-Security-Policy-Report-Only` and verify in the browser console.

### Frontend startup

**First run:**
```powershell
cd frontend
npm install
npm run dev          # API URL from .env.development (http://127.0.0.1:8000)
```

**Every later run:** `npm run dev`, then open http://localhost:5173. The backend API must be running (default http://127.0.0.1:8000) — see [Backend startup](#backend-startup).

### Frontend: Troubleshooting

| Problem | Fix |
|---|---|
| Network or CORS errors | Start the backend; check `VITE_API_BASE_URL`; make sure the backend's `CORS_ALLOWED_ORIGINS` contains the frontend origin |
| Changed `.env` has no effect | Restart `npm run dev` (or rebuild for production) |
| Signed out unexpectedly | The refresh token expired or the backend secret key changed; sign in again |
| Registration stops at the SMS step | In development the SMS code is printed in the backend terminal; in production an SMS provider must be configured |
| Deep link returns 404 on the static host | Configure the SPA fallback to `index.html` |
| `npm test` reports worker start-up errors on the first run | Run it again |
| `npm ci` fails | Use Node.js 20.19 or newer and keep `package-lock.json` in sync with `package.json` |
