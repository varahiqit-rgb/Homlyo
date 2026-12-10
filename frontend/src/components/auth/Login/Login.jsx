// ============================================================
// HOMLYO LOGIN PAGE
//
// Email + password is the only sign-in method offered in the frontend.
// Normal users and admins use this same page; where a sign-in lands
// (dashboard, the page a sign-in prompt guarded, or /admin/dashboard for
// Admin Dashboard accounts) is decided by postLoginTarget() from the
// server's user object.
//
// Mobile OTP (SMS) and WhatsApp OTP sign-in are intentionally hidden here.
// The backend endpoints (/api/accounts/login/otp/...), the API client
// (authApi.requestLoginOtp / verifyLoginOtp), AuthContext.loginWithOtp and
// the panel component (./MobileOtpLogin.jsx) are kept, so the option can be
// brought back by rendering <MobileOtpLogin> again.
// ============================================================

import { useState } from "react";

import AuthShell from "../AuthShell";
import AccountTypeTabs from "../AccountTypeTabs";
import { AGENT, readAuthRole } from "../authRole";
import { hasPostLoginRedirect, setPostLoginRedirect } from "../../../hooks/useRequireAuth";
import { useAuth } from "../../../auth/AuthContext";
import { rememberPhoneChannel, rememberVerification } from "../../../api/authApi";
import { postLoginTarget } from "../../../utils/postLoginTarget";

function Login({ navigateTo }) {
  const { login } = useAuth();

  // Agents / builders sign in with the same account; picking that tab only
  // changes where they land (their professional profile), and never
  // replaces a page a sign-in prompt was guarding.
  const [role, setRole] = useState(readAuthRole);
  const isAgent = role === AGENT;

  const onSignedIn = (user) => {
    if (isAgent && !hasPostLoginRedirect()) setPostLoginRedirect("professional");
    navigateTo(postLoginTarget(user));
  };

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
      // Back to the page a sign-in prompt was guarding (e.g. a Home Page
      // search or "View Details"), else the (admin) dashboard. Done here
      // because App.jsx's guest-page redirect never sees this render: the
      // session and this navigation land in the same update.
      onSignedIn(data?.user);
    } catch (err) {
      if (err?.status === 403 && err?.data?.code === "account_unverified") {
        // The OTP page reads the address (and which step - email or
        // phone - is still pending) from storage; the backend has already
        // sent a fresh code for that step (the phone one by SMS).
        rememberVerification(email.trim(), err.data.verification);
        rememberPhoneChannel(err.data.phone_channel || "sms");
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
      title={isAgent ? "Agent & builder sign in" : "Welcome back"}
      subtitle={
        isAgent
          ? "Sign in to manage your professional profile, RERA verification and listings"
          : "Sign in to your HOMLYO account"
      }
      switchPrompt={isAgent ? "New agent or builder?" : "Don't have an account?"}
      switchLabel={isAgent ? "Register as an agent" : "Create one"}
      switchTo="register"
    >
      <AccountTypeTabs value={role} onChange={setRole} idPrefix="login-role" />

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
