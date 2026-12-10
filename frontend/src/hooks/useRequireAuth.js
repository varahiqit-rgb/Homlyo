// ============================================================
// HOMLYO - reusable login-gating hook
//
// Wraps any click handler that should only run for a signed-in user. If the
// caller is logged out, the intended action is deferred, a target page is
// stashed for after login, and the caller opens <LoginRequiredModal/>
// (this hook only tracks state - it renders nothing itself).
//
// Uses its OWN sessionStorage key (separate from the existing
// `homlyo_nav_payload` key App.jsx already uses for page payloads) so the
// two never collide.
// ============================================================

import { useCallback, useState } from "react";

import { useAuth } from "../auth/AuthContext";
import { safeSessionSet } from "../utils/storage";

const REDIRECT_KEY = "homlyo_redirect_after_login";
// Same key App.jsx's navigateTo() uses for a page payload (e.g. a property
// id) - reused here so a page reached via post-login redirect can read the
// payload exactly as if navigateTo(page, payload) had been called directly.
const NAV_PAYLOAD_KEY = "homlyo_nav_payload";

export function setPostLoginRedirect(page) {
  if (!page) return;
  try {
    window.sessionStorage.setItem(REDIRECT_KEY, page);
  } catch {
    /* ignore */
  }
}

/** True when a page is already waiting for the user after sign-in. */
export function hasPostLoginRedirect() {
  try {
    return Boolean(window.sessionStorage.getItem(REDIRECT_KEY));
  } catch {
    return false;
  }
}

export function consumePostLoginRedirect() {
  try {
    const page = window.sessionStorage.getItem(REDIRECT_KEY);
    if (page) window.sessionStorage.removeItem(REDIRECT_KEY);
    return page || null;
  } catch {
    return null;
  }
}

export default function useRequireAuth(navigateTo) {
  const { isAuthenticated } = useAuth();
  const [pending, setPending] = useState(null); // { targetPage } | null

  /**
   * requireAuth(action, targetPage?, payload?)
   *   - signed in  -> runs `action()` immediately.
   *   - signed out -> opens the login-required modal; `targetPage` (an
   *     app page key) is where the user lands automatically after login.
   *     `payload` (e.g. a property id) is stashed the same way
   *     navigateTo(page, payload) would, so the destination page reads it
   *     exactly as if it had been navigated to directly.
   */
  const requireAuth = useCallback(
    (action, targetPage, payload) => {
      if (isAuthenticated) {
        action?.();
        return;
      }
      if (payload !== undefined) {
        safeSessionSet(NAV_PAYLOAD_KEY, JSON.stringify(payload));
      }
      setPending({ targetPage: targetPage || null });
    },
    [isAuthenticated],
  );

  const closeModal = useCallback(() => setPending(null), []);

  const continueToLogin = useCallback(() => {
    setPostLoginRedirect(pending?.targetPage);
    setPending(null);
    navigateTo("login");
  }, [pending, navigateTo]);

  const continueToRegister = useCallback(() => {
    setPostLoginRedirect(pending?.targetPage);
    setPending(null);
    navigateTo("register");
  }, [pending, navigateTo]);

  return {
    requireAuth,
    isModalOpen: pending !== null,
    closeModal,
    continueToLogin,
    continueToRegister,
  };
}
