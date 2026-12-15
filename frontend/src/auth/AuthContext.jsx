// ============================================================
// HOMLYO - authentication state
//
// Single source of truth for "who is the current user".
//  * On mount it verifies the stored access token against the backend
//    (GET /api/accounts/me/). If that fails, the session is treated as
//    logged-out - a tampered localStorage flag cannot grant access.
//  * Role information used for UI gating always comes from the server
//    response, never from localStorage. The backend still enforces every
//    permission independently.
//  * Listens for the global "auth-logout" event (fired by the API layer
//    when a token refresh fails) and clears state immediately.
// ============================================================

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  fetchMe,
  loginUser as apiLogin,
  verifyLoginOtp as apiVerifyLoginOtp,
  logoutUser as apiLogout,
  getStoredUser,
} from "../api/authApi";
import { getAccessToken } from "../api/api";
import { AUTH_LOGOUT_EVENT, STORAGE_KEYS } from "../utils/constants";
import { setSavedTimeZone } from "../utils/preferences";
import { safeSet } from "../utils/storage";

const AuthContext = createContext(null);

// A connection error (no HTTP status) on start-up is usually momentary - a
// flaky mobile network or the server restarting. Retry it a couple of times
// before showing the user as signed out. A real 401/403 is never retried.
const STARTUP_RETRY_MS = [800, 2000];
async function fetchMeRetrying() {
  for (let i = 0; ; i += 1) {
    try {
      return await fetchMe();
    } catch (err) {
      if (err?.status || i >= STARTUP_RETRY_MS.length) throw err;
      await new Promise((r) => setTimeout(r, STARTUP_RETRY_MS[i]));
    }
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [bootstrapped, setBootstrapped] = useState(false);
  const mounted = useRef(true);

  const applyUser = useCallback((nextUser) => {
    setUser(nextUser);
    if (nextUser?.role) safeSet(STORAGE_KEYS.userRole, nextUser.role);
    if (nextUser?.name != null) safeSet(STORAGE_KEYS.userName, nextUser.name);
    if (nextUser?.email) safeSet(STORAGE_KEYS.userEmail, nextUser.email);
    // The account-level display time zone (Profile) follows the user to
    // every device; blank means "use this browser's zone".
    if (nextUser && "timezone" in nextUser) setSavedTimeZone(nextUser.timezone || "");
  }, []);

  // --- bootstrap: confirm the session with the backend --------------
  useEffect(() => {
    mounted.current = true;

    (async () => {
      if (!getAccessToken()) {
        setBootstrapped(true);
        return;
      }
      try {
        const me = await fetchMeRetrying();
        if (mounted.current) applyUser(me);
      } catch {
        // invalid/expired session - the API layer already cleared tokens.
        // (Still unreachable after the retries: tokens are kept, so the
        // next page load signs the user straight back in.)
        if (mounted.current) setUser(null);
      } finally {
        if (mounted.current) setBootstrapped(true);
      }
    })();

    return () => {
      mounted.current = false;
    };
  }, [applyUser]);

  // --- react to forced logout from the API layer -------------------
  useEffect(() => {
    const onForcedLogout = () => setUser(null);
    window.addEventListener(AUTH_LOGOUT_EVENT, onForcedLogout);
    return () => window.removeEventListener(AUTH_LOGOUT_EVENT, onForcedLogout);
  }, []);

  const login = useCallback(
    async (email, password) => {
      const data = await apiLogin(email, password);
      // Prefer the server's user object; fall back to a minimal shape.
      applyUser(data?.user || getStoredUser());
      return data;
    },
    [applyUser]
  );

  // Mobile sign-in: same session handling as e-mail/password.
  const loginWithOtp = useCallback(
    async ({ mobile, country, otp }) => {
      const data = await apiVerifyLoginOtp({ mobile, country, otp });
      applyUser(data?.user || getStoredUser());
      return data;
    },
    [applyUser]
  );

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } finally {
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await fetchMe();
      applyUser(me);
      return me;
    } catch {
      setUser(null);
      return null;
    }
  }, [applyUser]);

  const value = useMemo(
    () => ({
      user,
      role: user?.role || null,
      isAuthenticated: Boolean(user),
      isVerified: Boolean(user?.is_verified),
      bootstrapped,
      login,
      loginWithOtp,
      logout,
      refreshUser,
      hasRole: (roles) =>
        !roles ||
        roles.length === 0 ||
        (user ? roles.includes(user.role) : false),
    }),
    [user, bootstrapped, login, loginWithOtp, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an <AuthProvider>");
  }
  return ctx;
}
