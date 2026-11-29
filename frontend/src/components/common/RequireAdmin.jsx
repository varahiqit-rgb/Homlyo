// ============================================================
// HOMLYO - Admin Dashboard route guard (main bundle, intentionally tiny)
//
// Runs BEFORE the lazily-loaded admin bundle is requested, so a signed-out
// visitor or a normal user who types /admin/... never downloads it.
//
//  * signed out          -> remember the admin URL, go to login
//  * signed in, no admin -> back to the user dashboard
//  * admin capability    -> render (the admin bundle then confirms with the
//                           server via GET /api/admin/me/)
//
// The decision uses only `can_access_admin_panel` from the server's
// /api/accounts/me/ response - never a role stored in localStorage. Every
// Admin API enforces the same rule independently.
// ============================================================

import { useEffect } from "react";

import { useAuth } from "../../auth/AuthContext";
import { canAccessAdminPanel } from "../../utils/auth";
import { rememberAdminRedirect } from "../../utils/adminRedirect";
import Loader from "./Loader";

export default function RequireAdmin({ children, navigateTo, page, fallback = "dashboard" }) {
  const { isAuthenticated, bootstrapped, user } = useAuth();
  const allowed = isAuthenticated && canAccessAdminPanel(user);

  useEffect(() => {
    if (!bootstrapped) return;
    if (!isAuthenticated) {
      rememberAdminRedirect(page);
      navigateTo("login");
    } else if (!allowed) {
      navigateTo(fallback);
    }
  }, [bootstrapped, isAuthenticated, allowed, navigateTo, page, fallback]);

  if (!bootstrapped) return <Loader label="Checking your session..." />;
  if (!allowed) return <Loader label="Redirecting..." />;
  return children;
}
