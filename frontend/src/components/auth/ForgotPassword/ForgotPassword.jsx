// ============================================================
// FORGOT PASSWORD  (email -> code -> new password, on one page)
//
//   Step 1  email     POST /api/accounts/password-reset/
//                     neutral answer; a 6-digit code (and a fallback link)
//                     is e-mailed when the account exists
//   Step 2  code      POST /api/accounts/password-reset/verify-otp/
//                     returns a single-use reset token (kept in memory only)
//   Step 3  password  POST /api/accounts/password-reset/confirm/
//
// Everything happens on /forgot-password, so the flow never depends on the
// host serving a second deep link. The code is never stored or logged here;
// the backend owns expiry, attempt limits, cooldown and single use.
// ============================================================

import { useEffect, useRef, useState } from "react";

import AuthShell from "../AuthShell";
import NewPasswordForm from "../ResetPassword/NewPasswordForm";
import { resetErrorMessage } from "../ResetPassword/resetErrors";
import { requestPasswordReset, verifyPasswordResetOtp } from "../../../api/authApi";

// Mirrors the backend's OTP_RESEND_COOLDOWN_SECONDS (default 60s).
const RESEND_COOLDOWN = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STEPS = [
  { key: "email", label: "Email" },
  { key: "code", label: "Code" },
  { key: "password", label: "New password" },
];

const COPY = {
  email: {
    title: "Forgot your password?",
    subtitle: "Enter the email address you use for HOMLYO and we'll send you a 6-digit code.",
  },
  code: {
    title: "Enter the code",
    subtitle: "Check your email for a 6-digit password reset code.",
  },
  password: {
    title: "Choose a new password",
    subtitle: "Setting a new password signs you out on every other device.",
  },
  done: {
    title: "Password updated",
    subtitle: "You can now sign in with your new password.",
  },
};

function ForgotPassword({ navigateTo }) {
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [expiryMinutes, setExpiryMinutes] = useState(5);
  const busy = useRef(false);
  const headingRef = useRef(null);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Keyboard and screen-reader users land at the top of each new step.
  useEffect(() => {
    headingRef.current?.focus?.();
  }, [step]);

  const run = async (fn) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError("");
    try {
      await fn();
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  const sendCode = (isResend = false) =>
    run(async () => {
      const address = email.trim();
      if (!EMAIL_RE.test(address)) {
        setError("Enter a valid email address.");
        return;
      }
      try {
        const data = await requestPasswordReset(address);
        if (data?.code_expiry_minutes) setExpiryMinutes(data.code_expiry_minutes);
        setCooldown(Number(data?.resend_after) || RESEND_COOLDOWN);
        setOtp("");
        setInfo(
          isResend
            ? "If an account exists for this email address, a new code is on its way."
            : "If an account exists for this email address, we have sent a 6-digit code to it.",
        );
        setStep("code");
      } catch (err) {
        setError(resetErrorMessage(err, "We couldn't send the code. Please try again."));
      }
    });

  const verifyCode = () =>
    run(async () => {
      if (!/^\d{6}$/.test(otp)) {
        setError("Enter the 6-digit code from the email.");
        return;
      }
      try {
        const data = await verifyPasswordResetOtp(email.trim(), otp);
        setResetToken(data?.reset_token || "");
        setOtp("");
        setInfo("");
        setStep("password");
      } catch (err) {
        setOtp("");
        setError(resetErrorMessage(err, "That code is incorrect or has expired."));
      }
    });

  const copy = COPY[step];
  const stepIndex = STEPS.findIndex((s) => s.key === step);

  return (
    <AuthShell
      navigateTo={navigateTo}
      title={copy.title}
      subtitle={copy.subtitle}
      switchPrompt="Remembered your password?"
      switchLabel="Back to sign in"
      switchTo="login"
    >
      <h2 className="hm-visually-hidden" tabIndex={-1} ref={headingRef}>
        {step === "done" ? copy.title : `Step ${stepIndex + 1} of 3: ${copy.title}`}
      </h2>

      {step !== "done" && (
        <ol className="au-steps au-steps--3" aria-label="Password reset progress">
          {STEPS.map((s, i) => (
            <li
              key={s.key}
              className={i === stepIndex ? "is-current" : i < stepIndex ? "is-done" : ""}
              aria-current={i === stepIndex ? "step" : undefined}
            >
              {s.label}
            </li>
          ))}
        </ol>
      )}

      {step === "email" && (
        <form
          className="au-form"
          onSubmit={(e) => {
            e.preventDefault();
            sendCode(false);
          }}
          noValidate
        >
          <div className="hm-field">
            <label className="hm-label" htmlFor="fp-email">
              Email address
            </label>
            <input
              id="fp-email"
              className="hm-input"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          {error && (
            <div className="hm-alert hm-alert--error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="hm-btn hm-btn--lg hm-btn--block" disabled={loading}>
            {loading ? (
              <>
                <span className="hm-spinner" /> Sending…
              </>
            ) : (
              "Send code"
            )}
          </button>
        </form>
      )}

      {step === "code" && (
        <form
          className="au-form"
          onSubmit={(e) => {
            e.preventDefault();
            verifyCode();
          }}
          noValidate
        >
          <p className="au-otp-hint">
            Code sent to <strong>{email.trim()}</strong> (if it has a HOMLYO account). The code
            expires in {expiryMinutes} minutes and can be used once.
          </p>

          {info && !error && (
            <div className="hm-alert hm-alert--success" role="status">
              {info}
            </div>
          )}

          <div className="hm-field">
            <label className="hm-label" htmlFor="fp-otp">
              6-digit code
            </label>
            <input
              id="fp-otp"
              name="otp"
              className="hm-input au-otp"
              type="text"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="••••••"
              maxLength={6}
              inputMode="numeric"
              autoComplete="one-time-code"
              required
            />
          </div>

          {error && (
            <div className="hm-alert hm-alert--error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="hm-btn hm-btn--lg hm-btn--block" disabled={loading}>
            {loading ? (
              <>
                <span className="hm-spinner" /> Verifying…
              </>
            ) : (
              "Verify code"
            )}
          </button>

          <button
            type="button"
            className="hm-btn hm-btn--ghost hm-btn--block"
            onClick={() => sendCode(true)}
            disabled={loading || cooldown > 0}
          >
            {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
          </button>

          <button
            type="button"
            className="au-link-btn au-switch-channel"
            onClick={() => {
              setStep("email");
              setOtp("");
              setError("");
              setInfo("");
            }}
            disabled={loading}
          >
            Use a different email address
          </button>
        </form>
      )}

      {step === "password" && (
        <NewPasswordForm
          token={resetToken}
          idPrefix="fp"
          onDone={() => {
            setResetToken("");
            setStep("done");
          }}
        />
      )}

      {step === "done" && (
        <div className="au-form">
          <div className="hm-alert hm-alert--success" role="status">
            Your password has been updated successfully. For your security, you have been signed
            out on all other devices.
          </div>
          <button
            type="button"
            className="hm-btn hm-btn--lg hm-btn--block"
            onClick={() => navigateTo("login")}
          >
            Go to sign in
          </button>
        </div>
      )}
    </AuthShell>
  );
}

export default ForgotPassword;
