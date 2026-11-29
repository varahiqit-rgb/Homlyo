// ============================================================
// REGISTER PAGE
//
// Open to users in any country. Two verifications follow, both required
// before the account can sign in:
//   1. a 6-digit code e-mailed to the address below
//   2. a 6-digit code sent by SMS to the mobile number below
// ============================================================

import { useState } from "react";

import AuthShell from "../AuthShell";
import PhoneInput from "../../ui/PhoneInput/PhoneInput";
import { registerUser } from "../../../api/authApi";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The API returns {detail, errors: {field: [msg]}}; show field messages
// next to their inputs and anything else in the banner.
const fieldErrorsFrom = (err) => {
  const errors = err?.data?.errors;
  if (!errors || typeof errors !== "object") return {};
  const out = {};
  for (const [key, value] of Object.entries(errors)) {
    const msg = Array.isArray(value) ? value.find((v) => typeof v === "string") : value;
    if (typeof msg === "string") out[key === "country" ? "mobile" : key] = msg;
  }
  return out;
};

function Register({ navigateTo }) {
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [phone, setPhone] = useState({ country: "IN", national: "", e164: "", valid: false });
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  const update = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setFieldErrors((fe) => ({ ...fe, [key]: "" }));
  };

  const validate = () => {
    const fe = {};
    if (form.name.trim().length < 2) fe.name = "Please enter your full name.";
    if (!EMAIL_RE.test(form.email.trim())) fe.email = "Enter a valid email address.";
    if (!phone.national.trim()) fe.mobile = "Enter your mobile number.";
    else if (!phone.valid) fe.mobile = "This number doesn't look right for the selected country.";
    if (form.password.length < 10) fe.password = "Use at least 10 characters.";
    return fe;
  };

  // ----------------------------------------------------------
  // registerUser() POSTs to /api/accounts/register/. The backend creates
  // the unverified account and e-mails the first code; the response is
  // deliberately neutral, so any non-error result moves on to the OTP
  // screen (registerUser() stashes the e-mail for it). The SMS code is
  // only sent after the e-mail code is confirmed.
  // ----------------------------------------------------------
  const handleRegister = async (event) => {
    event.preventDefault();
    setError("");
    const fe = validate();
    setFieldErrors(fe);
    if (Object.keys(fe).length) return;

    setLoading(true);
    try {
      await registerUser({
        name: form.name.trim(),
        email: form.email.trim(),
        mobile: phone.e164,
        country: phone.country,
        password: form.password,
      });
      navigateTo("verify-otp");
    } catch (err) {
      const fromServer = fieldErrorsFrom(err);
      setFieldErrors(fromServer);
      if (!Object.keys(fromServer).length) setError(err?.message || "Registration failed.");
    } finally {
      setLoading(false);
    }
  };

  const errorFor = (key) =>
    fieldErrors[key] ? (
      <span id={`reg-${key}-error`} className="hm-error-text" role="alert">
        {fieldErrors[key]}
      </span>
    ) : null;

  return (
    <AuthShell
      navigateTo={navigateTo}
      title="Create your account"
      subtitle="Join HOMLYO from anywhere to discover, verify and secure property in India"
      switchPrompt="Already have an account?"
      switchLabel="Sign in"
      switchTo="login"
    >
      <form className="au-form" onSubmit={handleRegister} noValidate>
        <div className="hm-field">
          <label className="hm-label" htmlFor="reg-name">
            Full name
          </label>
          <input
            id="reg-name"
            className="hm-input"
            type="text"
            autoComplete="name"
            placeholder="Your full name"
            value={form.name}
            onChange={update("name")}
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? "reg-name-error" : undefined}
            required
          />
          {errorFor("name")}
        </div>

        <div className="hm-field">
          <label className="hm-label" htmlFor="reg-email">
            Email address
          </label>
          <input
            id="reg-email"
            className="hm-input"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={form.email}
            onChange={update("email")}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "reg-email-error" : undefined}
            required
          />
          {errorFor("email")}
        </div>

        <PhoneInput
          id="reg-mobile"
          label="Mobile number"
          country={phone.country}
          value={phone.national}
          onChange={(next) => {
            setPhone(next);
            setFieldErrors((fe) => ({ ...fe, mobile: "" }));
          }}
          error={fieldErrors.mobile}
          hint="We'll text a verification code to this number."
          required
        />

        <div className="hm-field">
          <label className="hm-label" htmlFor="reg-password">
            Password
          </label>
          <div className="au-pw">
            <input
              id="reg-password"
              className="hm-input"
              type={showPw ? "text" : "password"}
              autoComplete="new-password"
              placeholder="At least 10 characters"
              value={form.password}
              onChange={update("password")}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby="reg-password-help"
              required
              minLength={10}
            />
            <button
              type="button"
              className="au-pw__toggle"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? "Hide password" : "Show password"}
            >
              {showPw ? "Hide" : "Show"}
            </button>
          </div>
          {fieldErrors.password ? (
            errorFor("password")
          ) : (
            <span id="reg-password-help" className="hm-error-text" style={{ color: "var(--hm-text-muted)" }}>
              Use 10+ characters with a mix of letters and numbers.
            </span>
          )}
        </div>

        {error && (
          <div className="hm-alert hm-alert--error" role="alert">
            {error}
          </div>
        )}

        <button type="submit" className="hm-btn hm-btn--lg hm-btn--block" disabled={loading}>
          {loading ? (
            <>
              <span className="hm-spinner" /> Creating account…
            </>
          ) : (
            "Create account"
          )}
        </button>
      </form>
    </AuthShell>
  );
}

export default Register;
