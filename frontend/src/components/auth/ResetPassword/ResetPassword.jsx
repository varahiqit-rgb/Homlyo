// ============================================================
// RESET PASSWORD  (consume the emailed token)
// ============================================================

import { useMemo, useState } from "react";

import AuthShell from "../AuthShell";
import { confirmPasswordReset } from "../../../api/authApi";

function readTokenFromUrl() {
  try {
    return new URLSearchParams(window.location.search).get("token") || "";
  } catch {
    return "";
  }
}

function ResetPassword({ navigateTo }) {
  const initialToken = useMemo(readTokenFromUrl, []);

  const [token, setToken] = useState(initialToken);
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    if (!token.trim()) {
      setError("This reset link is missing its token. Please request a new link.");
      return;
    }
    if (pw.length < 10) {
      setError("Password must be at least 10 characters.");
      return;
    }
    if (pw !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      await confirmPasswordReset({
        token: token.trim(),
        newPassword: pw,
        confirmPassword: confirm,
      });
      setDone(true);
      setTimeout(() => navigateTo("login"), 1800);
    } catch (err) {
      const fieldErrors =
        err?.data && typeof err.data === "object"
          ? Object.values(err.data)
              .flat()
              .filter((v) => typeof v === "string")
          : [];
      setError(
        fieldErrors[0] ||
          err?.message ||
          "This reset link is invalid or has expired."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      navigateTo={navigateTo}
      title="Choose a new password"
      subtitle="Your new password signs out every other session"
      switchPrompt="Need a new link?"
      switchLabel="Request one"
      switchTo="forgot-password"
    >
      {done ? (
        <div className="hm-alert hm-alert--success" role="status">
          Your password has been reset. Redirecting you to sign in…
        </div>
      ) : (
        <form className="au-form" onSubmit={handleSubmit} noValidate>
          {!initialToken && (
            <div className="hm-field">
              <label className="hm-label" htmlFor="rp-token">
                Reset token
              </label>
              <input
                id="rp-token"
                className="hm-input"
                type="text"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste the token from your email link"
                required
              />
            </div>
          )}

          <div className="hm-field">
            <label className="hm-label" htmlFor="rp-pw">
              New password
            </label>
            <div className="au-pw">
              <input
                id="rp-pw"
                className="hm-input"
                type={showPw ? "text" : "password"}
                autoComplete="new-password"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                minLength={10}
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
          </div>

          <div className="hm-field">
            <label className="hm-label" htmlFor="rp-confirm">
              Confirm new password
            </label>
            <input
              id="rp-confirm"
              className="hm-input"
              type={showPw ? "text" : "password"}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              minLength={10}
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
                <span className="hm-spinner" /> Updating…
              </>
            ) : (
              "Set new password"
            )}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default ResetPassword;
