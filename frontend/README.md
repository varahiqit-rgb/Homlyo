# HOMLYO — Frontend

React + Vite single-page application for HOMLYO (SecureMyProperty). For the project overview, workflows and the complete application setup, see the [root README](../README.md).

---

## Contents

1. [React / Vite setup](#react--vite-setup)
2. [Dependencies](#dependencies)
3. [Project structure](#project-structure)
4. [Navigation and pages](#navigation-and-pages)
5. [Components](#components)
6. [API integration](#api-integration)
7. [Environment configuration](#environment-configuration)
8. [Testing and linting](#testing-and-linting)
9. [Production build](#production-build)
10. [Frontend startup](#frontend-startup)
11. [Troubleshooting](#troubleshooting)

---

## React / Vite setup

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

## Dependencies

| Package | Purpose |
|---|---|
| `react`, `react-dom` | UI library |
| `lucide-react` | Icons |
| `libphonenumber-js` | International phone parsing/validation (same metadata as the backend's `phonenumbers`) |
| `country-flag-icons` | Country flags in the phone-number picker |

Development: `vite`, `@vitejs/plugin-react`, `vitest`, `@testing-library/react`, `jsdom`, `oxlint`, `@types/react`, `@types/react-dom`.

Install exact versions from the lock file with `npm ci` (CI and production) or `npm install` (development).

## Project structure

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

## Navigation and pages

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

## Components

| Folder | Contents |
|---|---|
| `components/auth/` | Login, Register (with international phone input), VerifyOTP (e-mail step, then SMS step), ForgotPassword, ResetPassword, shared `AuthShell` |
| `components/home/` | Landing page: navbar, hero, trust bar, services, how-it-works, stats, marketplace preview, enquiry form, final call to action, footer |
| `components/pages/` | One folder per page listed above (plus `Dashboard/AdminAssessmentQueue.jsx`, `Payment/PaymentModeBanner.jsx`, `Profile/PhoneSection.jsx` and `Profile/PreferencesCard.jsx`) |
| `components/ui/` | `AppShell` (sidebar layout), `Card`, `Badge`, `StatusBadge`, `ConfirmDialog`, `States` (loading/empty/error), `PropertyCard`, `PropertyImage` (responsive AVIF/WebP), `Price` (INR with optional indicative conversion), `AppointmentTime` (IST + local time), `VerificationTimeline`, `PhoneInput` (country picker with flags) |
| `components/common/` | `Loader`, `ProtectedRoute`, `LoginRequiredModal`, `HeroPicture` |

## API integration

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

## Environment configuration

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

## Testing and linting

```powershell
npm test          # Vitest, single run
npm run lint      # oxlint
```

Tests sit next to the code they cover (`*.test.js` / `*.test.jsx`): API client and Razorpay checkout helper, authentication context, international registration and phone input, Home, Dashboard, Properties, Verification, Property Protection, Payment, Payments and Staff Visits pages, the verification timeline, and formatting utilities. They run in jsdom with Testing Library; `src/test/setup.js` cleans up the DOM, clears storage and restores mocks after each test.

Run a single file with `npx vitest run src/utils/format.test.js`, or watch mode with `npx vitest`.

Lint rules (`.oxlintrc.json`): `react/rules-of-hooks` (error) and `react/only-export-components` (warning), with the `react` and `oxc` plugins.

## Production build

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

## Frontend startup

**First run:**
```powershell
cd frontend
npm install
npm run dev          # API URL from .env.development (http://127.0.0.1:8000)
```

**Every later run:** `npm run dev`, then open http://localhost:5173. The backend API must be running (default http://127.0.0.1:8000) — see [backend/README.md](../backend/README.md#backend-startup).

## Troubleshooting

| Problem | Fix |
|---|---|
| Network or CORS errors | Start the backend; check `VITE_API_BASE_URL`; make sure the backend's `CORS_ALLOWED_ORIGINS` contains the frontend origin |
| Changed `.env` has no effect | Restart `npm run dev` (or rebuild for production) |
| Signed out unexpectedly | The refresh token expired or the backend secret key changed; sign in again |
| Registration stops at the SMS step | In development the SMS code is printed in the backend terminal; in production an SMS provider must be configured |
| Deep link returns 404 on the static host | Configure the SPA fallback to `index.html` |
| `npm test` reports worker start-up errors on the first run | Run it again |
| `npm ci` fails | Use Node.js 20.19 or newer and keep `package-lock.json` in sync with `package.json` |
