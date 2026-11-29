// ============================================================
// HOMLYO - PUBLIC CONTACT / ENQUIRY API
// ============================================================

import { apiPost } from "./api";

/**
 * Submit a Home Page enquiry.
 * Public endpoint (no auth) - rate limited + validated server-side.
 */
export const submitEnquiry = async (payload) =>
  apiPost("/api/dashboard/enquiries/", payload, { authenticated: false });
