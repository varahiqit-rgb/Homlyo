// ============================================================
// HOMLYO - shared frontend constants
// ============================================================

// Backend API base URL. Comes from the build-time environment
// (frontend/.env -> VITE_API_BASE_URL). Never hardcode secrets here;
// only VITE_* values are bundled into the client.
// An explicitly EMPTY value means "same origin" (a web server that serves
// the app and proxies /api/ to Django); unset falls back to the local
// development server.
export const API_BASE_URL =
  (import.meta.env && import.meta.env.VITE_API_BASE_URL) ??
  "https://api.homlyo.com";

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
