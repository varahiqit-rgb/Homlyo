// ============================================================
// FORGOT PASSWORD  (request a reset link)
// ============================================================

import { useState } from "react";

import AuthShell from "../AuthShell";
import { requestPasswordReset } from "../../../api/authApi";

function ForgotPassword({ navigateTo }) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      // Backend always responds neutrally (no account enumeration).
      await requestPasswordReset(email.trim());
      setDone(true);
    } catch (err) {
      setError(err?.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      navigateTo={navigateTo}
      title="Reset your password"
      subtitle="We'll email you a secure link to set a new password"
      switchPrompt="Remembered it?"
      switchLabel="Back to sign in"
      switchTo="login"
    >
      {done ? (
        <div className="hm-alert hm-alert--success" role="status">
          If an account exists for that email address, a password reset link
          has been sent. The link expires in 15 minutes.
        </div>
      ) : (
        <form className="au-form" onSubmit={handleSubmit} noValidate>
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

          <button
            type="submit"
            className="hm-btn hm-btn--lg hm-btn--block"
            disabled={loading}
          >
            {loading ? (
              <>
                <span className="hm-spinner" /> Sending…
              </>
            ) : (
              "Send reset link"
            )}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default ForgotPassword;
