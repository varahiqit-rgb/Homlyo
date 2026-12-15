// ============================================================
// NEW PASSWORD FORM - the last step of a password reset.
//
// Shared by the Forgot password code flow (token from the verified code)
// and the e-mailed link (/reset-password?token=...). The backend runs the
// real password rules and consumes the single-use token; this form only
// checks what it can in the browser first.
// ============================================================

import { useRef, useState } from "react";

import { confirmPasswordReset } from "../../../api/authApi";
import { PASSWORD_MIN_LENGTH, resetErrorMessage } from "./resetErrors";

export default function NewPasswordForm({ token, onDone, idPrefix = "np" }) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy.current) return;
    setError("");
    if (!token) {
      setError("This reset session has expired. Please request a new code.");
      return;
    }
    if (pw.length < PASSWORD_MIN_LENGTH) {
      setError(`Your password must be at least ${PASSWORD_MIN_LENGTH} characters long.`);
      return;
    }
    if (pw !== confirm) {
      setError("The passwords do not match.");
      return;
    }
    busy.current = true;
    setLoading(true);
    try {
      await confirmPasswordReset({ token, newPassword: pw, confirmPassword: confirm });
      onDone?.();
    } catch (err) {
      setError(resetErrorMessage(err, "This reset link is invalid or has expired."));
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  return (
    <form className="au-form" onSubmit={handleSubmit} noValidate>
      <div className="hm-field">
        <label className="hm-label" htmlFor={`${idPrefix}-pw`}>
          New password
        </label>
        <div className="au-pw">
          <input
            id={`${idPrefix}-pw`}
            className="hm-input"
            type={showPw ? "text" : "password"}
            autoComplete="new-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            minLength={PASSWORD_MIN_LENGTH}
            aria-describedby={`${idPrefix}-pw-hint`}
            required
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
        <span id={`${idPrefix}-pw-hint`} className="au-hint">
          At least {PASSWORD_MIN_LENGTH} characters. Avoid common or easily guessed passwords.
        </span>
      </div>

      <div className="hm-field">
        <label className="hm-label" htmlFor={`${idPrefix}-confirm`}>
          Confirm new password
        </label>
        <input
          id={`${idPrefix}-confirm`}
          className="hm-input"
          type={showPw ? "text" : "password"}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          minLength={PASSWORD_MIN_LENGTH}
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
            <span className="hm-spinner" /> Updating…
          </>
        ) : (
          "Set new password"
        )}
      </button>
    </form>
  );
}
