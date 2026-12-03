// ============================================================
// Mobile sign-in with a one-time code (SMS or WhatsApp)
//
//   1. number (with country)  -> POST /api/accounts/login/otp/request/
//   2. 6-digit code           -> POST /api/accounts/login/otp/verify/
//
// Works only for an existing account whose number is verified; never
// creates an account. The server answers step 1 the same way whether or not
// the number is registered, so this screen never says "no such account".
// Codes are never shown or stored here.
// ============================================================

import { useEffect, useRef, useState } from "react";

import PhoneInput from "../../ui/PhoneInput/PhoneInput";
import { requestLoginOtp } from "../../../api/authApi";
import { useAuth } from "../../../auth/AuthContext";

// Fallback when the server does not say (it mirrors OTP_RESEND_COOLDOWN_SECONDS).
const RESEND_COOLDOWN = 60;

const LABEL = { sms: "SMS", whatsapp: "WhatsApp" };

export default function MobileOtpLogin({ channel, phone, onPhoneChange, available, onSignedIn }) {
  const { loginWithOtp } = useAuth();
  const label = LABEL[channel];

  const [step, setStep] = useState("number"); // number | code
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [phoneError, setPhoneError] = useState("");
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState("info");
  const otpRef = useRef(null);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  useEffect(() => {
    if (step === "code") otpRef.current?.focus();
  }, [step]);

  const show = (nextTone, text) => {
    setTone(nextTone);
    setMessage(text);
  };

  const sendCode = async () => {
    setMessage("");
    if (!phone.national.trim()) return setPhoneError("Enter your mobile number.");
    if (!phone.valid) return setPhoneError("This number doesn't look right for the selected country.");
    setPhoneError("");

    setLoading(true);
    try {
      const data = await requestLoginOtp({ mobile: phone.e164, country: phone.country, channel });
      setStep("code");
      setOtp("");
      setCooldown(Number(data?.retry_after) || RESEND_COOLDOWN);
      show(
        "info",
        data?.simulated
          ? `Development mode: the ${label} message was not really sent - the code is printed in the backend console.`
          : data?.detail || `If this number belongs to a verified account, a code has been sent by ${label}.`
      );
    } catch (err) {
      if (err?.data?.retry_after) setCooldown(Number(err.data.retry_after) || RESEND_COOLDOWN);
      const fieldMsg = err?.data?.errors?.mobile;
      if (fieldMsg) setPhoneError(Array.isArray(fieldMsg) ? fieldMsg[0] : String(fieldMsg));
      else show(err?.status === 503 || err?.status === 429 ? "warning" : "error",
        err?.message || `We couldn't send the ${label} code right now.`);
    } finally {
      setLoading(false);
    }
  };

  const onSend = (e) => {
    e.preventDefault();
    sendCode();
  };

  const onVerify = async (e) => {
    e.preventDefault();
    setMessage("");
    if (otp.length !== 6) return show("error", "Please enter the 6-digit code.");
    setLoading(true);
    try {
      const data = await loginWithOtp({ mobile: phone.e164, country: phone.country, otp });
      onSignedIn(data?.user);
    } catch (err) {
      show("error", err?.message || "The code is invalid or has expired. Please request a new one.");
    } finally {
      setLoading(false);
    }
  };

  const alert = message && (
    <div className={`hm-alert hm-alert--${tone}`} role={tone === "error" ? "alert" : "status"}>
      {message}
    </div>
  );

  if (available === false) {
    return (
      <div className="au-form">
        <div className="hm-alert hm-alert--warning" role="status">
          {channel === "whatsapp"
            ? "WhatsApp sign-in isn't available yet. Please continue with Mobile OTP (SMS) or Email."
            : "SMS sign-in isn't available right now. Please continue with Email."}
        </div>
      </div>
    );
  }

  if (step === "number") {
    return (
      <form className="au-form" onSubmit={onSend} noValidate>
        <PhoneInput
          id={`login-${channel}-mobile`}
          label="Registered mobile number"
          country={phone.country}
          value={phone.national}
          onChange={(next) => {
            onPhoneChange(next);
            setPhoneError("");
          }}
          error={phoneError}
          hint={`We'll send a 6-digit sign-in code by ${label}.`}
          required
        />
        {alert}
        <button
          type="submit"
          className="hm-btn hm-btn--lg hm-btn--block"
          disabled={loading || cooldown > 0}
        >
          {loading ? (
            <>
              <span className="hm-spinner" /> Sending code…
            </>
          ) : cooldown > 0 ? (
            `Send code in ${cooldown}s`
          ) : (
            `Send code by ${label}`
          )}
        </button>
      </form>
    );
  }

  return (
    <form className="au-form" onSubmit={onVerify} noValidate>
      {/* "requested", not "sent": the server answers the same way for a
          number with no account, so this screen must not claim delivery. */}
      <p className="au-otp-hint au-otp-hint--flush">
        Code requested by {label} for <strong>{phone.e164}</strong>
      </p>
      <div className="hm-field">
        <label className="hm-label" htmlFor={`login-${channel}-otp`}>
          6-digit sign-in code
        </label>
        <input
          ref={otpRef}
          id={`login-${channel}-otp`}
          className="hm-input au-otp"
          type="text"
          value={otp}
          onChange={(e) => /^\d*$/.test(e.target.value) && setOtp(e.target.value.slice(0, 6))}
          placeholder="••••••"
          maxLength={6}
          inputMode="numeric"
          autoComplete="one-time-code"
          required
        />
      </div>
      {alert}
      <button type="submit" className="hm-btn hm-btn--lg hm-btn--block" disabled={loading}>
        {loading ? (
          <>
            <span className="hm-spinner" /> Signing in…
          </>
        ) : (
          "Verify and sign in"
        )}
      </button>
      <div className="au-otp-actions">
        <button
          type="button"
          className="hm-btn hm-btn--ghost"
          onClick={sendCode}
          disabled={loading || cooldown > 0}
        >
          {cooldown > 0 ? `Resend code in ${cooldown}s` : `Resend ${label} code`}
        </button>
        <button
          type="button"
          className="au-link-btn"
          onClick={() => {
            setStep("number");
            setMessage("");
          }}
        >
          Use a different number
        </button>
      </div>
    </form>
  );
}
