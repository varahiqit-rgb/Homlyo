// ============================================================
// RESET PASSWORD  (the fallback link e-mailed with the reset code)
//
// /reset-password?token=...  The token is read once from the URL and then
// removed from the address bar, so it does not linger in history or get
// copied with the page address. The code flow on /forgot-password is the
// main route; this page finishes the same reset from the link.
// ============================================================

import { useEffect, useState } from "react";

import AuthShell from "../AuthShell";
import NewPasswordForm from "./NewPasswordForm";

function readTokenFromUrl() {
  try {
    return new URLSearchParams(window.location.search).get("token") || "";
  } catch {
    return "";
  }
}

function ResetPassword({ navigateTo }) {
  const [token] = useState(readTokenFromUrl);
  const [done, setDone] = useState(false);

  // Keep the page, drop the secret from the visible URL.
  useEffect(() => {
    if (!token) return;
    try {
      window.history.replaceState(window.history.state, "", "/reset-password");
    } catch {
      /* sandboxed */
    }
  }, [token]);

  if (!token) {
    return (
      <AuthShell
        navigateTo={navigateTo}
        title="This reset link is incomplete"
        subtitle="Request a new 6-digit code to reset your password."
        switchPrompt="Remembered your password?"
        switchLabel="Back to sign in"
        switchTo="login"
      >
        <div className="au-form">
          <div className="hm-alert hm-alert--error" role="alert">
            The link you opened is missing its security token, or it has already been used.
          </div>
          <button
            type="button"
            className="hm-btn hm-btn--lg hm-btn--block"
            onClick={() => navigateTo("forgot-password")}
          >
            Request a new code
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      navigateTo={navigateTo}
      title={done ? "Password updated" : "Choose a new password"}
      subtitle={
        done
          ? "You can now sign in with your new password."
          : "Setting a new password signs you out on every other device."
      }
      switchPrompt="Need a new code?"
      switchLabel="Request one"
      switchTo="forgot-password"
    >
      {done ? (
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
      ) : (
        <NewPasswordForm token={token} idPrefix="rp" onDone={() => setDone(true)} />
      )}
    </AuthShell>
  );
}

export default ResetPassword;
