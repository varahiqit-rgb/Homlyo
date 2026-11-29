// ============================================================
// HOMLYO - role / capability helpers
//
// /api/accounts/me/ returns `capabilities` computed by the backend
// (accounts.models.User.capabilities). They only decide which back-office
// screens are SHOWN - every action is enforced again by the API.
// The role fallback covers a session restored before `capabilities`
// existed.
// ============================================================

import { ROLES } from "./constants";

const isAdminRole = (user) => user?.role === ROLES.ADMIN;

/** Admin or legal expert: property verification decisions + document review. */
export const canReviewVerification = (user) =>
  Boolean(
    user?.capabilities?.review_verification ??
      (isAdminRole(user) || user?.role === ROLES.LEGAL)
  );

/** Admin or security executive: Secure Property assessment queue. */
export const canManageAssessments = (user) =>
  Boolean(
    user?.capabilities?.manage_assessments ??
      (isAdminRole(user) || user?.role === ROLES.SECURITY)
  );

/**
 * Admin Dashboard (/admin/*). Strict on purpose: only the server-computed
 * `can_access_admin_panel` flag from /api/accounts/me/ counts (active +
 * verified + superuser or role "admin"). No role/localStorage fallback, and
 * Django is_staff alone does not qualify. The Admin API re-checks every
 * request regardless.
 */
export const canAccessAdminPanel = (user) => user?.can_access_admin_panel === true;
