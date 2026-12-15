// ============================================================
// HOMLYO - AUTHENTICATION API
// ============================================================

import {
  apiGet,
  apiPost,
  clearAuthData,
  setTokens,
  getRefreshToken,
} from "./api";
import { STORAGE_KEYS } from "../utils/constants";
import { safeGet, safeSet, safeRemove } from "../utils/storage";

// ------------------------------------------------------------
// REGISTER  ->  POST /api/accounts/register/
//
// The backend responds neutrally ("if the details are valid, a code has
// been sent") whether or not the email already exists - so we can't tell
// from the response. We stash the email locally so the OTP screen knows
// which address to verify. The OTP itself is generated + emailed by the
// backend (console-printed in development); it never comes back here.
// ------------------------------------------------------------
export const registerUser = async (userData) => {
  const data = await apiPost("/api/accounts/register/", userData, {
    authenticated: false,
  });
  if (userData?.email) {
    safeSet(STORAGE_KEYS.verificationEmail, userData.email);
    safeSet(STORAGE_KEYS.verificationStep, "email");
  }
  return data;
};

// Remember where the user is in the two-step (email -> phone) flow so a
// refresh or a later sign-in attempt lands on the right screen.
export const rememberVerification = (email, verification) => {
  if (email) safeSet(STORAGE_KEYS.verificationEmail, email);
  const pending = verification?.pending || [];
  safeSet(STORAGE_KEYS.verificationStep, pending[0] === "phone" ? "phone" : "email");
};

export const getVerificationStep = () =>
  safeGet(STORAGE_KEYS.verificationStep) === "phone" ? "phone" : "email";

const finishVerification = () => {
  safeRemove(STORAGE_KEYS.verificationEmail);
  safeRemove(STORAGE_KEYS.verificationStep);
  safeRemove(STORAGE_KEYS.verificationChannel);
};

// ------------------------------------------------------------
// PHONE CODE CHANNEL  ("sms" | "whatsapp")
// Chosen on the registration form, switchable on the OTP screen.
// ------------------------------------------------------------
export const PHONE_CHANNELS = ["sms", "whatsapp"];

export const rememberPhoneChannel = (channel) =>
  safeSet(STORAGE_KEYS.verificationChannel, channel === "whatsapp" ? "whatsapp" : "sms");

export const getPhoneChannel = () =>
  safeGet(STORAGE_KEYS.verificationChannel) === "whatsapp" ? "whatsapp" : "sms";

// GET /api/accounts/otp-channels/ -> { sms: bool, whatsapp: bool }
// Which channels the server can deliver by right now (no secrets).
export const getOtpChannels = async () =>
  apiGet("/api/accounts/otp-channels/", { authenticated: false });

// ------------------------------------------------------------
// VERIFY EMAIL OTP  ->  POST /api/accounts/verify-otp/
//
// Step 1 of 2. On success the e-mail is verified and the response says
// what comes next: `next: "phone"` (the SMS code has been sent, or
// `sms_error` explains why not) or `next: "login"` (account complete).
// Errors (bad / expired code, too many attempts) propagate as thrown
// Errors whose message is the backend's own `detail` string.
// ------------------------------------------------------------
export const verifyOTP = async (email, otp, phoneChannel) => {
  const data = await apiPost(
    "/api/accounts/verify-otp/",
    // phone_channel: how to deliver the phone code that follows (default SMS).
    phoneChannel ? { email, otp, phone_channel: phoneChannel } : { email, otp },
    { authenticated: false }
  );
  if (data?.next === "phone") safeSet(STORAGE_KEYS.verificationStep, "phone");
  else finishVerification();
  return data;
};

// ------------------------------------------------------------
// VERIFY PHONE (SMS) OTP  ->  POST /api/accounts/verify-phone-otp/
// Step 2 of 2 - the account becomes verified and can sign in.
// ------------------------------------------------------------
export const verifyPhoneOTP = async (email, otp) => {
  const data = await apiPost(
    "/api/accounts/verify-phone-otp/",
    { email, otp },
    { authenticated: false }
  );
  finishVerification();
  return data;
};

export const resendPhoneOTP = async (email, channel) =>
  apiPost(
    "/api/accounts/resend-phone-otp/",
    channel ? { email, channel } : { email },
    { authenticated: false }
  );

// ------------------------------------------------------------
// SIGNED-IN PHONE VERIFY / CHANGE (SMS code to the target number)
//   POST /api/accounts/phone/          { mobile, country, password? }
//   POST /api/accounts/phone/confirm/  { otp }
// The account number only changes after the code is confirmed.
// ------------------------------------------------------------
export const requestPhoneVerification = async ({ mobile, country, password }) =>
  apiPost("/api/accounts/phone/", { mobile, country, ...(password ? { password } : {}) });

export const confirmPhoneVerification = async (otp) =>
  apiPost("/api/accounts/phone/confirm/", { otp });

// ------------------------------------------------------------
// RESEND OTP  ->  POST /api/accounts/resend-otp/
//
// Neutral response for unknown emails; 429 + `retry_after` when the
// server-side resend cooldown is still active.
// ------------------------------------------------------------
export const resendOTP = async (email) =>
  apiPost("/api/accounts/resend-otp/", { email }, { authenticated: false });

// Store the JWT pair + display fields from a successful sign-in response
// (e-mail/password and mobile OTP return the same shape).
const persistSession = (data, fallbackEmail = "") => {
  if (!data?.access) return;
  setTokens({ access: data.access, refresh: data.refresh });
  safeSet(STORAGE_KEYS.isLoggedIn, "true");

  const user = data.user || {};
  safeSet(STORAGE_KEYS.userName, user.name || "");
  safeSet(STORAGE_KEYS.userEmail, user.email || fallbackEmail);
  safeSet(STORAGE_KEYS.userRole, user.role || "user");
};

// ------------------------------------------------------------
// LOGIN  ->  POST /api/accounts/login/
// ------------------------------------------------------------
export const loginUser = async (email, password) => {
  const data = await apiPost(
    "/api/accounts/login/",
    { email, password },
    { authenticated: false }
  );
  persistSession(data, email);
  return data;
};

// ------------------------------------------------------------
// MOBILE SIGN-IN (one-time code by SMS or WhatsApp)
//   POST /api/accounts/login/otp/request/  { mobile, country, channel }
//   POST /api/accounts/login/otp/verify/   { mobile, country, otp }
// The request answers neutrally whether or not the number is registered.
// Verify returns the same { access, refresh, user } as e-mail sign-in.
// ------------------------------------------------------------
export const requestLoginOtp = async ({ mobile, country, channel }) =>
  apiPost(
    "/api/accounts/login/otp/request/",
    { mobile, country, channel },
    { authenticated: false }
  );

export const verifyLoginOtp = async ({ mobile, country, otp }) => {
  const data = await apiPost(
    "/api/accounts/login/otp/verify/",
    { mobile, country, otp },
    { authenticated: false }
  );
  persistSession(data);
  return data;
};

// ------------------------------------------------------------
// LOGOUT  ->  POST /api/accounts/logout/  (revokes refresh token)
// ------------------------------------------------------------
export const logoutUser = async () => {
  const refresh = getRefreshToken();
  try {
    if (refresh) {
      await apiPost("/api/accounts/logout/", { refresh });
    }
  } catch {
    // Even if the server call fails, the local session must be cleared.
  } finally {
    clearAuthData();
  }
  return { success: true };
};

// ------------------------------------------------------------
// PASSWORD RESET
// ------------------------------------------------------------
export const requestPasswordReset = async (email) =>
  apiPost("/api/accounts/password-reset/", { email }, { authenticated: false });

// Forgot password step 2: the e-mailed code -> { reset_token } for step 3.
export const verifyPasswordResetOtp = async (email, otp) =>
  apiPost(
    "/api/accounts/password-reset/verify-otp/",
    { email, otp },
    { authenticated: false }
  );

export const confirmPasswordReset = async ({
  token,
  newPassword,
  confirmPassword,
}) =>
  apiPost(
    "/api/accounts/password-reset/confirm/",
    {
      token,
      new_password: newPassword,
      confirm_password: confirmPassword,
    },
    { authenticated: false }
  );

// ------------------------------------------------------------
// CURRENT USER  ->  GET /api/accounts/me/   (server is source of truth)
// ------------------------------------------------------------
export const fetchMe = async () => apiGet("/api/accounts/me/");

// ------------------------------------------------------------
// LOCAL HELPERS (display only - never trusted for authorization)
// ------------------------------------------------------------
export const getStoredUser = () => ({
  name: safeGet(STORAGE_KEYS.userName) || "",
  email: safeGet(STORAGE_KEYS.userEmail) || "",
  role: safeGet(STORAGE_KEYS.userRole) || "user",
});

export const isLoggedIn = () =>
  Boolean(safeGet(STORAGE_KEYS.access) && safeGet(STORAGE_KEYS.isLoggedIn) === "true");

// ------------------------------------------------------------
// CHANGE SIGN-IN EMAIL (two steps, OTP sent to the NEW address)
//   POST /api/accounts/email-change/          { new_email, password }
//   POST /api/accounts/email-change/confirm/  { otp }
// The email only changes after the code is confirmed; the old address
// receives a notice.
// ------------------------------------------------------------
export const requestEmailChange = async (newEmail, password) =>
  apiPost("/api/accounts/email-change/", { new_email: newEmail, password });

export const confirmEmailChange = async (otp) => {
  const data = await apiPost("/api/accounts/email-change/confirm/", { otp });
  if (data?.user?.email) safeSet(STORAGE_KEYS.userEmail, data.user.email);
  return data;
};
