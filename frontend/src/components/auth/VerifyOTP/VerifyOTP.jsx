// ============================================================
// VERIFY ACCOUNT  (two steps, both required)
//
//   Step 1  email  -> code e-mailed at registration
//                     POST /api/accounts/verify-otp/
//   Step 2  phone  -> code sent by SMS once the e-mail is confirmed
//                     POST /api/accounts/verify-phone-otp/
//
// The backend is the source of truth for every check (hash compare,
// expiry, attempt limits, resend cooldown, SMS daily caps); this page only
// renders its responses. Codes are never shown or stored client-side.
//
// When no SMS provider is configured the backend says so (sms_error);
// this page shows that honestly instead of claiming a text was sent.
// ============================================================

import { useEffect, useState } from "react";

import AuthShell from "../AuthShell";
import {
  getVerificationStep,
  resendOTP,
  resendPhoneOTP,
  verifyOTP,
  verifyPhoneOTP,
} from "../../../api/authApi";
import { safeGet } from "../../../utils/storage";
import { STORAGE_KEYS } from "../../../utils/constants";

// Mirrors the backend's OTP_RESEND_COOLDOWN_SECONDS (default 60s).
const RESEND_COOLDOWN = 60;

const STEP_COPY = {
  email: {
    title: "Verify your email",
    subtitle: "Step 1 of 2 · Enter the 6-digit code we emailed you",
    label: "6-digit email verification code",
  },
  phone: {
    title: "Verify your mobile number",
    subtitle: "Step 2 of 2 · Enter the 6-digit code we sent by SMS",
    label: "6-digit SMS verification code",
  },
};

function VerifyOTP({ navigateTo }) {
  const email = safeGet(STORAGE_KEYS.verificationEmail) || "";

  const [step, setStep] = useState(getVerificationStep);
  const [otp, setOtp] = useState("");
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState("info"); // info | success | error | warning
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [phoneHint, setPhoneHint] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const show = (nextTone, text) => {
    setTone(nextTone);
    setMessage(text);
  };

  const handleOtpChange = (event) => {
    const value = event.target.value;
    if (/^\d*$/.test(value)) setOtp(value.slice(0, 6));
  };

  // Response of the e-mail step: move on to the SMS step (or finish).
  const afterEmailVerified = (data) => {
    if (data?.next !== "phone") {
      show("success", data?.detail || "Account verified successfully!");
      setTimeout(() => navigateTo("login"), 1500);
      return;
    }
    setStep("phone");
    setOtp("");
    setPhoneHint(data?.verification?.phone_hint || "");
    if (data?.sms_sent) {
      setCooldown(RESEND_COOLDOWN);
      show(
        "success",
        data?.sms_simulated
          ? "Email verified. Development mode: the SMS was not really sent - the code is printed in the backend console."
          : "Email verified. We've sent a code to your mobile number."
      );
    } else {
      const err = data?.sms_error;
      if (err?.retry_after) setCooldown(Number(err.retry_after) || RESEND_COOLDOWN);
      show(
        "warning",
        `Email verified. ${err?.detail || "We couldn't send the SMS code yet."} You can request a new code below.`
      );
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");

    if (!email) {
      show("error", "Email information is missing. Please register or sign in again.");
      return;
    }
    if (otp.length !== 6) {
      show("error", "Please enter the 6-digit code.");
      return;
    }

    setLoading(true);
    try {
      if (step === "email") {
        afterEmailVerified(await verifyOTP(email, otp));
      } else {
        const data = await verifyPhoneOTP(email, otp);
        show("success", data?.detail || "Mobile number verified. You can now sign in.");
        setTimeout(() => navigateTo("login"), 1500);
      }
    } catch (err) {
      // 400 generic invalid/expired; 429 too many attempts.
      show("error", err?.message || "The code is invalid or has expired.");
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setMessage("");
    try {
      const data = step === "email" ? await resendOTP(email) : await resendPhoneOTP(email);
      setCooldown(RESEND_COOLDOWN);
      if (step === "phone" && data?.sms_simulated) {
        show("info", "Development mode: the new SMS code is printed in the backend console.");
      } else {
        show("info", data?.detail || "A new code has been sent.");
      }
    } catch (err) {
      show(err?.status === 503 ? "warning" : "error", err?.message || "Unable to resend the code right now.");
      if (err?.data?.retry_after) setCooldown(Number(err.data.retry_after) || RESEND_COOLDOWN);
    }
  };

  const copy = STEP_COPY[step];

  return (
    <AuthShell
      navigateTo={navigateTo}
      title={copy.title}
      subtitle={copy.subtitle}
      switchPrompt={step === "email" ? "Entered the wrong email?" : "Need to start again?"}
      switchLabel="Back to register"
      switchTo="register"
    >
      <ol className="au-steps" aria-label="Verification progress">
        <li className={step === "email" ? "is-current" : "is-done"} aria-current={step === "email" ? "step" : undefined}>
          Email
        </li>
        <li className={step === "phone" ? "is-current" : ""} aria-current={step === "phone" ? "step" : undefined}>
          Mobile
        </li>
      </ol>

      {email && step === "email" && (
        <p className="au-otp-hint">
          Code sent to <strong>{email}</strong>
        </p>
      )}
      {step === "phone" && (
        <p className="au-otp-hint">
          {phoneHint ? (
            <>
              Code sent by SMS to <strong>{phoneHint}</strong>
            </>
          ) : (
            "Code sent by SMS to the mobile number on your account"
          )}
        </p>
      )}

      <form className="au-form" onSubmit={handleSubmit} noValidate>
        <div className="hm-field">
          <label className="hm-label hm-visually-hidden" htmlFor="otp">
            {copy.label}
          </label>
          <input
            id="otp"
            name="otp"
            className="hm-input au-otp"
            type="text"
            value={otp}
            onChange={handleOtpChange}
            placeholder="••••••"
            maxLength={6}
            inputMode="numeric"
            autoComplete="one-time-code"
            required
          />
        </div>

        {message && (
          <div
            className={`hm-alert hm-alert--${tone === "warning" ? "warning" : tone}`}
            role={tone === "error" ? "alert" : "status"}
          >
            {message}
          </div>
        )}

        <button type="submit" className="hm-btn hm-btn--lg hm-btn--block" disabled={loading}>
          {loading ? (
            <>
              <span className="hm-spinner" /> Verifying…
            </>
          ) : step === "email" ? (
            "Verify email"
          ) : (
            "Verify mobile number"
          )}
        </button>

        <button
          type="button"
          className="hm-btn hm-btn--ghost hm-btn--block"
          onClick={handleResend}
          disabled={loading || cooldown > 0}
        >
          {cooldown > 0 ? `Resend code in ${cooldown}s` : step === "email" ? "Resend email code" : "Resend SMS code"}
        </button>
      </form>
    </AuthShell>
  );
}

export default VerifyOTP;
