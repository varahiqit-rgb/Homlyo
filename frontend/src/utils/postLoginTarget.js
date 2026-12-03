// Where a successful sign-in lands (e-mail/password and mobile OTP alike).
//
//  1. The page a sign-in prompt was guarding (Home search, "View Details"):
//     the visitor's own explicit intent, for every account.
//  2. Admin Dashboard accounts: the /admin/... page they originally opened,
//     else /admin/dashboard.
//  3. Everyone else: the user dashboard.
//
// "Admin" is decided ONLY by the server's `can_access_admin_panel` in the
// sign-in response (active + verified + superuser/role admin). The Admin
// API re-checks it on every request, so nothing here grants access.
import { consumePostLoginRedirect } from "../hooks/useRequireAuth";
import { consumeAdminRedirect } from "./adminRedirect";
import { canAccessAdminPanel } from "./auth";

const ADMIN_PAGE_RE = /^admin\/[a-z-]+$/;

export const postLoginTarget = (user) => {
  const guarded = consumePostLoginRedirect();
  if (guarded) return guarded;
  if (canAccessAdminPanel(user)) {
    const requested = consumeAdminRedirect();
    return requested && ADMIN_PAGE_RE.test(requested) ? requested : "admin/dashboard";
  }
  return "dashboard";
};
