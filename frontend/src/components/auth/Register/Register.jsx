// ============================================================
// REGISTER PAGE
//
// Open to users in any country. Name, e-mail, mobile number (with its
// country code) and password are all required.
//
// Verification before the account can sign in:
//   * a 6-digit code e-mailed to the address below (always)
//   * a 6-digit code sent to the mobile number by SMS or WhatsApp - only
//     when PHONE_OTP_VERIFICATION_ENABLED is on (it is off while no real
//     SMS/WhatsApp provider is configured; the number is then saved but
//     not verified, and the SMS/WhatsApp choice below is not shown)
// ============================================================

import { useEffect, useState } from "react";

import AuthShell from "../AuthShell";
import AccountTypeTabs, { AgentSteps } from "../AccountTypeTabs";
import { AGENT, readAuthRole } from "../authRole";
import { setPostLoginRedirect } from "../../../hooks/useRequireAuth";
import PhoneInput from "../../ui/PhoneInput/PhoneInput";
import { getOtpChannels, registerUser, rememberPhoneChannel } from "../../../api/authApi";
import { PHONE_OTP_VERIFICATION_ENABLED } from "../../../utils/constants";

const CHANNEL_OPTIONS = [
  { key: "sms", label: "SMS", note: "Text message" },
  { key: "whatsapp", label: "WhatsApp", note: "WhatsApp message" },
];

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
  // "member" (buyer / owner) or "agent" (agent / builder): same account
  // type on the server; agents land on their professional profile after
  // their first sign-in to add RERA details and documents.
  const [role, setRole] = useState(readAuthRole);
  const isAgent = role === AGENT;
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [phone, setPhone] = useState({ country: "IN", national: "", e164: "", valid: false });
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [channel, setChannel] = useState("sms");
  // { sms, whatsapp } from the server; null = unknown (both offered).
  const [channels, setChannels] = useState(null);

  useEffect(() => {
    if (!PHONE_OTP_VERIFICATION_ENABLED) return undefined;
    let alive = true;
    getOtpChannels()
      .then((c) => alive && setChannels(c || null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // If the chosen channel turns out to be unavailable, fall back to one that works.
  useEffect(() => {
    if (channels && channels[channel] === false) {
      const working = CHANNEL_OPTIONS.find((o) => channels[o.key]);
      if (working) setChannel(working.key);
    }
  }, [channels, channel]);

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
  // screen (registerUser() stashes the e-mail for it). When phone OTP is
  // on, the SMS code is only sent after the e-mail code is confirmed.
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
      if (PHONE_OTP_VERIFICATION_ENABLED) rememberPhoneChannel(channel);
      // Agents / builders continue to the professional profile form after
      // confirming their e-mail and signing in.
      if (isAgent) setPostLoginRedirect("professional");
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
      title={isAgent ? "Agent & builder registration" : "Create your account"}
      subtitle={
        isAgent
          ? "Register as a real-estate agent or builder, then get your RERA registration verified by HOMLYO"
          : "Join HOMLYO from anywhere to discover, verify and secure property in India"
      }
      switchPrompt={isAgent ? "Already registered as an agent or builder?" : "Already have an account?"}
      switchLabel="Sign in"
      switchTo="login"
    >
      <AccountTypeTabs value={role} onChange={setRole} idPrefix="reg-role" />
      {isAgent && <AgentSteps />}

      <form className="au-form" onSubmit={handleRegister} noValidate key={role}>
        <div className="hm-field">
          <label className="hm-label" htmlFor="reg-name">
            {isAgent ? "Full name (as on your RERA registration)" : "Full name"}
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
          hint={
            PHONE_OTP_VERIFICATION_ENABLED
              ? "We'll send a verification code to this number."
              : "Choose your country code, then enter your mobile number."
          }
          required
        />

        {PHONE_OTP_VERIFICATION_ENABLED && (
        <fieldset className="au-channel">
          <legend className="hm-label">Verify my mobile number by</legend>
          <div className="au-channel__options">
            {CHANNEL_OPTIONS.map((o) => {
              const unavailable = channels?.[o.key] === false;
              return (
                <label
                  key={o.key}
                  className={`au-channel__opt${channel === o.key ? " is-checked" : ""}${
                    unavailable ? " is-disabled" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="reg-phone-channel"
                    value={o.key}
                    checked={channel === o.key}
                    disabled={unavailable}
                    onChange={() => setChannel(o.key)}
                  />
                  <span className="au-channel__text">
                    <strong>{o.label}</strong>
                    <small>{unavailable ? "Not available yet" : o.note}</small>
                  </span>
                </label>
              );
            })}
          </div>
          <span className="au-channel__help">
            Your email is verified first; the mobile code is sent right after.
          </span>
        </fieldset>
        )}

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
          ) : isAgent ? (
            "Create agent / builder account"
          ) : (
            "Create account"
          )}
        </button>
      </form>
    </AuthShell>
  );
}

export default Register;
