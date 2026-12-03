// ============================================================
// HOMLYO - shared frontend constants
// ============================================================

// Backend API base URL. Comes from the build-time environment, per Vite mode:
// frontend/.env.development (npm run dev -> http://127.0.0.1:8000) and
// frontend/.env.production (npm run build -> https://api.homlyo.com). Never hardcode secrets here;
// only VITE_* values are bundled into the client.
// An explicitly EMPTY value means "same origin" (a web server that serves
// the app and proxies /api/ to Django); unset falls back to the production
// API below. The frontend's Content-Security-Policy allows exactly this
// origin (security-headers.js).
export const API_BASE_URL =
  (import.meta.env && import.meta.env.VITE_API_BASE_URL) ??
  "https://api.homlyo.com";

// Phone (SMS / WhatsApp) OTP verification at registration. Off while no real
// SMS or WhatsApp provider is configured: the mobile number is still
// required and saved, but only the e-mail code is asked for. Turn on
// together with the backend's REGISTRATION_REQUIRE_PHONE_VERIFICATION=True.
export const PHONE_OTP_VERIFICATION_ENABLED = false;

// True only during `vite dev` / test. Used to gate noisy console output.
export const IS_DEV = Boolean(import.meta.env && import.meta.env.DEV);

// localStorage keys. Only non-sensitive display data + the JWT pair are
// stored; nothing else about the account is persisted client-side.
export const STORAGE_KEYS = {
  access: "access_token",
  refresh: "refresh_token",
  isLoggedIn: "isLoggedIn",
  userName: "user_name",
  userEmail: "user_email",
  userRole: "user_role",
  verificationEmail: "verification_email",
  // "email" | "phone" - which registration step the OTP screen should show.
  verificationStep: "verification_step",
  // "sms" | "whatsapp" - how the user chose to receive the phone code.
  verificationChannel: "verification_channel",
};

// Custom event dispatched on the window when the session becomes invalid
// (refresh failed / 401 that cannot be recovered). The AuthProvider
// listens for it and forces a clean logout.
export const AUTH_LOGOUT_EVENT = "homlyo:auth-logout";

// Application roles (must mirror the backend User.ROLE_CHOICES).
export const ROLES = {
  USER: "user",
  ADMIN: "admin",
  SECURITY: "security_executive",
  LEGAL: "legal_expert",
};
