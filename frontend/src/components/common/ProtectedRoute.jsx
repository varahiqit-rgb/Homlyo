// ============================================================
// HOMLYO - client-side route guard
//
// This app navigates by swapping a `currentPage` string (no react-router),
// so the guard is a wrapper component rather than a <Route>. It only
// controls what the browser *renders*; every protected API is still
// enforced server-side.
// ============================================================

import { useEffect } from "react";

import { useAuth } from "../../auth/AuthContext";
import Loader from "./Loader";

/**
 * Wrap a page that requires a signed-in user.
 *
 *   <RequireAuth navigateTo={navigateTo} roles={["admin"]}>
 *     <SomePage navigateTo={navigateTo} />
 *   </RequireAuth>
 */
export default function RequireAuth({
  children,
  navigateTo,
  roles = null,
  redirectTo = "login",
  fallback = "dashboard",
}) {
  const { isAuthenticated, bootstrapped, hasRole } = useAuth();

  const allowed = isAuthenticated && (!roles || hasRole(roles));

  useEffect(() => {
    if (!bootstrapped) return;
    if (!isAuthenticated) {
      // redirectTo={null}: the caller (App) already decides where a
      // signed-out visitor goes.
      if (redirectTo) navigateTo(redirectTo);
    } else if (roles && !hasRole(roles)) {
      navigateTo(fallback);
    }
  }, [bootstrapped, isAuthenticated, roles, hasRole, navigateTo, redirectTo, fallback]);

  if (!bootstrapped) {
    return <Loader label="Checking your session..." />;
  }
  if (!allowed) {
    return <Loader label="Redirecting..." />;
  }
  return children;
}

/** Inverse guard: pages only for signed-OUT visitors (login/register). */
export function RequireGuest({ children, navigateTo, redirectTo = "dashboard" }) {
  const { isAuthenticated, bootstrapped } = useAuth();

  useEffect(() => {
    if (bootstrapped && isAuthenticated) {
      navigateTo(redirectTo);
    }
  }, [bootstrapped, isAuthenticated, navigateTo, redirectTo]);

  if (!bootstrapped) return <Loader label="Loading..." />;
  if (isAuthenticated) return <Loader label="Redirecting..." />;
  return children;
}
