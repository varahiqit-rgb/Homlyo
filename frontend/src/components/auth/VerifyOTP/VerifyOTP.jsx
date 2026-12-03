// ============================================================
// VERIFY ACCOUNT
//
// While PHONE_OTP_VERIFICATION_ENABLED is off (no real SMS/WhatsApp
// provider yet) only step 1 exists: the e-mail code completes
// registration, and no SMS/WhatsApp step, choice or progress bar is shown.
// With it on, both steps are required:
//
//   Step 1  email  -> code e-mailed at registration
//                     POST /api/accounts/verify-otp/
//   Step 2  phone  -> code sent by SMS or WhatsApp (chosen at registration,
//                     switchable here) once the e-mail is confirmed
//                     POST /api/accounts/verify-phone-otp/
//
// The backend is the source of truth for every check (hash compare,
// expiry, attempt limits, resend cooldown, SMS daily caps); this page only
// renders its responses. Codes are never shown or stored client-side.
//
// When a channel has no provider configured the backend says so
// (sms_error, e.g. whatsapp_unavailable); this page shows that honestly
// instead of claiming a message was sent, and offers the other channel.
// ============================================================

import { useEffect, useState } from "react";

import AuthShell from "../AuthShell";
import {
  getOtpChannels,
  getPhoneChannel,
  getVerificationStep,
  rememberPhoneChannel,
  resendOTP,
  resendPhoneOTP,
  verifyOTP,
  verifyPhoneOTP,
} from "../../../api/authApi";
import { safeGet } from "../../../utils/storage";
import { PHONE_OTP_VERIFICATION_ENABLED, STORAGE_KEYS } from "../../../utils/constants";

// Mirrors the backend's OTP_RESEND_COOLDOWN_SECONDS (default 60s).
const RESEND_COOLDOWN = 60;

const STEP_COPY = {
  email: {
    title: "Verify your email",
    subtitle: PHONE_OTP_VERIFICATION_ENABLED
      ? "Step 1 of 2 · Enter the 6-digit code we emailed you"
      : "Enter the 6-digit code we emailed you",
    label: "6-digit email verification code",
  },
  phone: {
    title: "Verify your mobile number",
    subtitle: (via) => `Step 2 of 2 · Enter the 6-digit code we sent by ${via}`,
    label: (via) => `6-digit ${via} verification code`,
  },
};

const CHANNEL_LABEL = { sms: "SMS", whatsapp: "WhatsApp" };
const otherChannel = (c) => (c === "whatsapp" ? "sms" : "whatsapp");

function VerifyOTP({ navigateTo }) {
  const email = safeGet(STORAGE_KEYS.verificationEmail) || "";

  const [step, setStep] = useState(() =>
    PHONE_OTP_VERIFICATION_ENABLED ? getVerificationStep() : "email"
  );
  const [otp, setOtp] = useState("");
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState("info"); // info | success | error | warning
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [phoneHint, setPhoneHint] = useState("");
  // How the phone code is (or will be) delivered: "sms" | "whatsapp".
  const [channel, setChannel] = useState(getPhoneChannel);
  // { sms, whatsapp } from the server; null = unknown (offer both).
  const [channels, setChannels] = useState(null);
  const via = CHANNEL_LABEL[channel];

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
    if (!PHONE_OTP_VERIFICATION_ENABLED) {
      // The server still asks for a phone code although this build has no
      // phone step (the two settings disagree) - say so instead of
      // showing an SMS/WhatsApp screen.
      show(
        "warning",
        "Email verified. Your account still needs mobile verification, which isn't available yet. Please contact support."
      );
      return;
    }
    setStep("phone");
    setOtp("");
    setPhoneHint(data?.verification?.phone_hint || "");
    const used = data?.phone_channel === "whatsapp" ? "whatsapp" : data?.phone_channel === "sms" ? "sms" : channel;
    setChannel(used);
    const usedLabel = CHANNEL_LABEL[used];
    if (data?.sms_sent) {
      setCooldown(RESEND_COOLDOWN);
      show(
        "success",
        data?.sms_simulated
          ? `Email verified. Development mode: the ${used === "sms" ? "SMS" : "WhatsApp message"} was not really sent - the code is printed in the backend console.`
          : `Email verified. We've sent a code to your mobile number by ${usedLabel}.`
      );
    } else {
      const err = data?.sms_error;
      if (err?.retry_after) setCooldown(Number(err.retry_after) || RESEND_COOLDOWN);
      show(
        "warning",
        `Email verified. ${err?.detail || `We couldn't send the ${usedLabel} code yet.`} You can request a new code below.`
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
        afterEmailVerified(await verifyOTP(email, otp, channel));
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

  // Resend the current step's code; for the phone step optionally by the
  // other channel (the channel only switches once that send succeeds).
  const handleResend = async (nextChannel = channel) => {
    setMessage("");
    try {
      const data =
        step === "email" ? await resendOTP(email) : await resendPhoneOTP(email, nextChannel);
      setCooldown(RESEND_COOLDOWN);
      if (step === "phone") {
        setChannel(nextChannel);
        rememberPhoneChannel(nextChannel);
      }
      if (step === "phone" && data?.sms_simulated) {
        show(
          "info",
          `Development mode: the new ${CHANNEL_LABEL[nextChannel]} code is printed in the backend console.`
        );
      } else {
        show("info", data?.detail || "A new code has been sent.");
      }
    } catch (err) {
      show(err?.status === 503 ? "warning" : "error", err?.message || "Unable to resend the code right now.");
      if (err?.data?.retry_after) setCooldown(Number(err.data.retry_after) || RESEND_COOLDOWN);
    }
  };

  const alternative = otherChannel(channel);
  const canSwitch = step === "phone" && channels?.[alternative] !== false;

  // Phone-step wording names the channel ("…we sent by WhatsApp").
  const resolve = (text) => (typeof text === "function" ? text(via) : text);
  const copy = {
    title: STEP_COPY[step].title,
    subtitle: resolve(STEP_COPY[step].subtitle),
    label: resolve(STEP_COPY[step].label),
  };

  return (
    <AuthShell
      navigateTo={navigateTo}
      title={copy.title}
      subtitle={copy.subtitle}
      switchPrompt={step === "email" ? "Entered the wrong email?" : "Need to start again?"}
      switchLabel="Back to register"
      switchTo="register"
    >
      {PHONE_OTP_VERIFICATION_ENABLED && (
        <ol className="au-steps" aria-label="Verification progress">
          <li className={step === "email" ? "is-current" : "is-done"} aria-current={step === "email" ? "step" : undefined}>
            Email
          </li>
          <li className={step === "phone" ? "is-current" : ""} aria-current={step === "phone" ? "step" : undefined}>
            Mobile
          </li>
        </ol>
      )}

      {email && step === "email" && (
        <p className="au-otp-hint">
          Code sent to <strong>{email}</strong>
        </p>
      )}
      {step === "phone" && (
        <p className="au-otp-hint">
          {phoneHint ? (
            <>
              Code sent by {via} to <strong>{phoneHint}</strong>
            </>
          ) : (
            `Code sent by ${via} to the mobile number on your account`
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
          onClick={() => handleResend()}
          disabled={loading || cooldown > 0}
        >
          {cooldown > 0 ? `Resend code in ${cooldown}s` : step === "email" ? "Resend email code" : `Resend ${via} code`}
        </button>

        {canSwitch && (
          <button
            type="button"
            className="au-link-btn au-switch-channel"
            onClick={() => handleResend(alternative)}
            disabled={loading || cooldown > 0}
          >
            {cooldown > 0
              ? `Send by ${CHANNEL_LABEL[alternative]} instead (in ${cooldown}s)`
              : `Send by ${CHANNEL_LABEL[alternative]} instead`}
          </button>
        )}
      </form>
    </AuthShell>
  );
}

export default VerifyOTP;
