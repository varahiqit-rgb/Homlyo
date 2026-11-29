// ============================================================
// HOMLYO LOGIN PAGE
// ============================================================

import { useState } from "react";

import AuthShell from "../AuthShell";
import { useAuth } from "../../../auth/AuthContext";
import { rememberVerification } from "../../../api/authApi";

function Login({ navigateTo }) {
  const { login } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // ----------------------------------------------------------
  // HANDLE LOGIN  (logic unchanged — token storage + user state
  // are handled inside the auth layer)
  // ----------------------------------------------------------
  const handleLogin = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const data = await login(email.trim(), password);

      if (data?.user && data.user.is_verified === false) {
        rememberVerification(email.trim(), { pending: data.user.email_verified ? ["phone"] : ["email"] });
        navigateTo("verify-otp");
        return;
      }
      navigateTo("dashboard");
    } catch (err) {
      if (err?.status === 403 && err?.data?.code === "account_unverified") {
        // The OTP page reads the address (and which step - email or
        // SMS - is still pending) from storage; the backend has already
        // sent a fresh code for that step.
        rememberVerification(email.trim(), err.data.verification);
        navigateTo("verify-otp");
        return;
      }
      setError(err?.message || "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      navigateTo={navigateTo}
      title="Welcome back"
      subtitle="Sign in to your HOMLYO account"
      switchPrompt="Don't have an account?"
      switchLabel="Create one"
      switchTo="register"
    >
      <form className="au-form" onSubmit={handleLogin} noValidate>
        <div className="hm-field">
          <label className="hm-label" htmlFor="login-email">
            Email address
          </label>
          <input
            id="login-email"
            className="hm-input"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="hm-field">
          <div className="au-label-row">
            <label className="hm-label" htmlFor="login-password">
              Password
            </label>
            <button
              type="button"
              className="au-link-btn"
              onClick={() => navigateTo("forgot-password")}
            >
              Forgot password?
            </button>
          </div>
          <div className="au-pw">
            <input
              id="login-password"
              className="hm-input"
              type={showPw ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
              <span className="hm-spinner" /> Signing in…
            </>
          ) : (
            "Sign in"
          )}
        </button>
      </form>
    </AuthShell>
  );
}

export default Login;
