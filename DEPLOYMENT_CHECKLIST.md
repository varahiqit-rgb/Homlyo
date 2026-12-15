# HOMLYO – server administrator deployment checklist

This repository contains **no production hosting configuration** (see `README.md`).
The hosting provider for the website and for `api.homlyo.com` is not recorded anywhere
in the repo. Before deploying, the server administrator must confirm:

- Which host serves the **frontend** (nginx, Apache, IIS, Netlify, Vercel, Cloudflare Pages, S3/CloudFront, other).
- Which host serves the **API** (`https://api.homlyo.com`, from `frontend/.env.production`).
- Where **uploaded media** lives (local disk on the API server, or object storage).

Nothing below has been applied to production by the developer.

---

## 1. What the frontend developer has already prepared (in the repo)

| Item | File | Applies only if… |
|---|---|---|
| SPA fallback for Netlify / Cloudflare Pages | `frontend/public/_redirects` | the site is hosted on Netlify or Cloudflare Pages |
| SPA fallback for Apache | `frontend/public/.htaccess` | Apache with `AllowOverride FileInfo` (mod_rewrite on) |
| SPA fallback for Vercel | `frontend/vercel.json` | the site is hosted on Vercel |
| `404.html` copy of the app | generated into `dist/` by the Vite build | GitHub Pages / S3-style hosts that serve `404.html` for unknown paths |
| React "page not found" screen | `src/App.jsx` | always: unknown URLs render the app's own 404 page |
| Reset-password route | `/reset-password?token=…` handled by the app | always, if the SPA fallback works |
| Opt-in public media serving by Django | `SERVE_PUBLIC_MEDIA=true` | only if the web server cannot serve `/media/` itself |
| AVIF / WebP MIME types | registered in `backend/config/urls.py` | Django-served media only |

These files are inert on hosts they are not written for. **nginx and IIS need the administrator to add the rules below.**

## 2. What only the server administrator can configure

### 2.1 Frontend: SPA fallback

Every path that is not a real file must return `index.html` with **status 200**.

nginx:

```nginx
root /srv/homlyo/frontend/dist;
location / {
    try_files $uri $uri/ /index.html;
}
location /assets/ {
    try_files $uri =404;                      # hashed bundles: never fall back
    add_header Cache-Control "public, max-age=31536000, immutable";
}
location = /index.html {
    add_header Cache-Control "no-cache";      # new deploys are picked up at once
}
```

IIS: URL Rewrite rule "if not file and not directory → rewrite to `/index.html`".

Check after deploying, in a **fresh private window**, by typing each URL and pressing Refresh:

- [ ] `/` , `/login`, `/register`, `/forgot-password`
- [ ] `/dashboard`, `/my-properties`, `/verification` (redirect to sign-in when signed out)
- [ ] `/search`, `/property/<id>` for a real listing
- [ ] `/admin/dashboard` (admin account only)
- [ ] `/this-page-does-not-exist` → the **HOMLYO "page not found" screen**, not a server 404 page
- [ ] `/assets/<missing-file>.js` → a real **404**, not `index.html` (prevents blank-page caching bugs)

### 2.2 Reset-password links

Reset e-mails link to `FRONTEND_BASE_URL + /reset-password?token=<token>`.

- [ ] `FRONTEND_BASE_URL` on the API server is the public site URL (`https://…`, no trailing slash).
- [ ] The SPA fallback serves `/reset-password` (no server 404 rule, no redirect that drops the query string).
- [ ] No redirect rewrites `http→https` or `www→apex` **without keeping `?token=…`**.
- [ ] Access logs: the token appears in the URL query string. Keep access-log retention short, or strip query strings for `/reset-password` in the log format. Tokens are single-use and expire.
- [ ] Request a reset for a test account, open the e-mailed link and set a new password. Opening the same link again must say the link is no longer valid.

### 2.3 API routing (must never fall through to the SPA)

The API host serves only Django (gunicorn/uvicorn behind the web server):

| Path | Goes to |
|---|---|
| `/api/` (accounts, properties, admin, payments, memberships, chat, marketplace, security, dashboard) | Django |
| `/django-admin/` (or `DJANGO_ADMIN_URL`) | Django |
| `/healthz/` | Django |
| `/sitemap-listings.xml` | Django |
| `/static/` | files from `STATIC_ROOT` (`manage.py collectstatic`) |
| `/media/` | **public** uploaded photos (see 2.4) |

- [ ] `curl -i https://api.homlyo.com/api/properties/properties/?page_size=1` → `200` JSON, not HTML.
- [ ] `curl -i https://api.homlyo.com/api/does-not-exist/` → `404` JSON, not `index.html`.
- [ ] If frontend and API share one domain, the `/api/`, `/django-admin/`, `/static/`, `/media/` and `/healthz/` blocks come **before** the SPA `location /`.

### 2.4 Uploaded listing photos (`/media/`) – required for images to appear

Django serves `/media/` **only** when `DEBUG=True`. In production the API returns
photo URLs such as `https://api.homlyo.com/media/properties/2026/12/<name>.jpg`
and something must serve them, or every listing shows "Photo unavailable".

Choose **one**:

**A. Web server serves public media (recommended)**

```nginx
location /media/ {
    alias /srv/homlyo/media/;                 # = MEDIA_ROOT
    # Private uploads must never be public:
    location ~ ^/media/(property_documents|visit_photos|professional_documents)/ { return 404; }
    types { image/avif avif; image/webp webp; }
    add_header Cache-Control "public, max-age=2592000";
    add_header X-Content-Type-Options nosniff;
}
```

**B. Django serves public media**: set `SERVE_PUBLIC_MEDIA=true` on the API.
Django still blocks the three private folders. This is slower than option A, so use it only on hosts that cannot serve files.

Checks:

- [ ] Open the `image` URL of any listing from `/api/properties/properties/` → the photo loads (`200`, `Content-Type: image/jpeg`).
- [ ] An `image_sources` `.avif` URL → `Content-Type: image/avif`; `.webp` → `image/webp`.
- [ ] `https://api.homlyo.com/media/property_documents/anything` → **404**.
- [ ] `client_max_body_size 12m;` (nginx) or equivalent. Photos are up to 5 MB and verification documents up to 10 MB, plus form overhead.
- [ ] `MEDIA_ROOT` is on persistent storage, owned by the app user, and **included in backups**.

### 2.5 HTTPS, hosts and origins (API environment variables)

- [ ] `DJANGO_ALLOWED_HOSTS=api.homlyo.com`
- [ ] `CORS_ALLOWED_ORIGINS=https://homlyo.com,https://www.homlyo.com` (exact site origins, no trailing slash)
- [ ] `DJANGO_CSRF_TRUSTED_ORIGINS` = the same origins
- [ ] `FRONTEND_BASE_URL=https://homlyo.com`
- [ ] TLS on both hosts. If TLS ends at a proxy or load balancer, it must send `X-Forwarded-Proto: https` (Django trusts it via `SECURE_PROXY_SSL_HEADER`).
- [ ] `python manage.py check --deploy` shows no errors.
- [ ] Production cache: the default per-process cache can show a stale Home preview for up to 2 minutes with several workers. Configure a shared cache (Redis/Memcached) if that matters.

### 2.6 Sign-in and sign-out

- [ ] Sign in, refresh `/dashboard` → still signed in.
- [ ] Sign out → returned to Home; `/dashboard` now asks to sign in.
- [ ] Rate limits answer `429` with a friendly message. Check that the proxy passes the real client IP, so all users don't share one limit.

## 3. Deployment order

1. Back up the production database **and** `MEDIA_ROOT`.
2. API: install the new code → `pip install -r requirements.txt` → `python manage.py migrate` → `python manage.py collectstatic --noinput` → restart workers.
3. Check `/healthz/`, then the API checks in 2.3 and 2.4.
4. Frontend: `npm ci && npm run build` with the production `.env.production` → upload `dist/` (upload `index.html` **last**, so users never get an index pointing to assets that aren't there yet).
5. Run the checks in 2.1, 2.2 and 2.6 in a private window.

## 4. Rollback

- Frontend: redeploy the previous `dist/` (keep at least one previous build).
- API: redeploy the previous release and restart. The only new migration in this change set, `accounts/0008_password_reset_otp_purpose`, changes the allowed choices of an existing field. It changes no data. Roll back migrations only after checking `python manage.py showmigrations` and taking a fresh backup. **Never** roll back by restoring an old database over live data without a decision from the owner.
- Media: never delete `MEDIA_ROOT` on rollback.
