// ============================================================
// HOMLYO Admin Dashboard - API client
//
// Thin wrappers over the shared api.js helpers, so every call uses the
// existing JWT bearer header, single-flight token refresh on 401 and the
// forced-logout event. No separate auth logic lives here.
//
// Verification decisions and refunds deliberately call the EXISTING
// endpoints (state machines + e-mails stay single-sourced on the server).
// ============================================================

import { apiDelete, apiGet, apiPatch, apiPost, fetchAuthedBlobUrl } from "../api/api";

export const toQuery = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : "";
};

// --- access ------------------------------------------------------------
export const getAdminMe = () => apiGet("/api/admin/me/");

// --- overview / reports / system ---------------------------------------
export const getOverview = () => apiGet("/api/admin/overview/");
export const getReport = (params) => apiGet(`/api/admin/reports/${toQuery(params)}`);
export const getSystem = () => apiGet("/api/admin/system/");
export const reportExportUrl = (params) =>
  fetchAuthedBlobUrl(`/api/admin/reports/export/${toQuery(params)}`);

// --- users ---------------------------------------------------------------
export const listUsers = (params) => apiGet(`/api/admin/users/${toQuery(params)}`);
export const getUser = (id) => apiGet(`/api/admin/users/${id}/`);
export const updateUser = (id, body) => apiPatch(`/api/admin/users/${id}/`, body);

// --- properties ------------------------------------------------------------
export const listProperties = (params) => apiGet(`/api/admin/properties/${toQuery(params)}`);
export const getProperty = (id) => apiGet(`/api/admin/properties/${id}/`);
export const updateProperty = (id, body) => apiPatch(`/api/admin/properties/${id}/`, body);
export const deleteProperty = (id) => apiDelete(`/api/admin/properties/${id}/`);

// --- verification --------------------------------------------------------
export const listVerificationQueue = (params) =>
  apiGet(`/api/admin/verifications/properties/${toQuery(params)}`);
export const listOwnerVerifications = (params) =>
  apiGet(`/api/admin/verifications/owners/${toQuery(params)}`);
// Existing reviewer endpoints (admin passes IsVerificationReviewer).
export const decideVerification = (propertyId, action, reason = "") =>
  apiPost(`/api/properties/properties/${propertyId}/verify/`, { action, reason });
export const reviewDocument = (propertyId, docId, status, reviewerNote = "") =>
  apiPatch(`/api/properties/properties/${propertyId}/documents/${docId}/review/`, {
    status,
    reviewer_note: reviewerNote,
  });
export const openDocument = (downloadPath) => fetchAuthedBlobUrl(downloadPath);

// --- payments --------------------------------------------------------------
export const listTransactions = (params) =>
  apiGet(`/api/admin/payments/transactions/${toQuery(params)}`);
export const getTransaction = (id) => apiGet(`/api/admin/payments/transactions/${id}/`);
// Existing staff refund endpoint (full refunds only).
// No Idempotency-Key header: it is not in the API's CORS allow-list, so a
// cross-origin browser request carrying it fails its preflight. Duplicate
// refunds are still impossible - the server allows one active refund per
// payment (DB constraint) and answers a second attempt with 409.
export const listRefunds = (params) => apiGet(`/api/payments/refunds/${toQuery(params)}`);
export const createRefund = (reference, reason) =>
  apiPost("/api/payments/refunds/", { reference, reason });

// --- enquiries -------------------------------------------------------------
export const listEnquiries = (params) => apiGet(`/api/admin/enquiries/${toQuery(params)}`);
export const getEnquiry = (id) => apiGet(`/api/admin/enquiries/${id}/`);
export const updateEnquiry = (id, status) => apiPatch(`/api/admin/enquiries/${id}/`, { status });

// --- own profile (existing endpoints) --------------------------------------
export const getProfile = () => apiGet("/api/dashboard/profile/");
export const updateProfile = (body) => apiPatch("/api/dashboard/profile/", body);
export const changePassword = (body) => apiPost("/api/dashboard/change-password/", body);
