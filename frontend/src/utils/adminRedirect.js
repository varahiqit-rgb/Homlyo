// Where to send a signed-out visitor after login when they opened an
// /admin/... URL. sessionStorage only; honoured by App.jsx only when the
// server reports can_access_admin_panel.
import { safeSessionGet, safeSessionRemove, safeSessionSet } from "./storage";

const ADMIN_REDIRECT_KEY = "homlyo_admin_redirect";

export const rememberAdminRedirect = (page) => {
  if (page) safeSessionSet(ADMIN_REDIRECT_KEY, page);
};

export const consumeAdminRedirect = () => {
  const page = safeSessionGet(ADMIN_REDIRECT_KEY);
  if (page) safeSessionRemove(ADMIN_REDIRECT_KEY);
  return page || null;
};
