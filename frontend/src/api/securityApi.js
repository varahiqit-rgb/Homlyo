// ============================================================
// HOMLYO - SECURE PROPERTY API
//
// The Secure Property module is deliberately separate from the Properties
// listing and from Verification. These endpoints drive the protection
// workflow: pick an eligible property -> assessment -> plan -> order ->
// (test) payment -> activation. None of them ever change a property's
// public listing visibility.
// ============================================================

import { apiGet, apiPost } from "./api";

// The "select a property" step: the caller's own properties, each tagged
// with whether it already has active protection or an open assessment.
export const getEligibleProperties = async () =>
  apiGet("/api/security/eligible-properties/");

// My security assessments (most recent first).
export const getAssessments = async () => apiGet("/api/security/assessments/");

export const getAssessment = async (id) =>
  apiGet(`/api/security/assessments/${id}/`);

// Start an assessment for a property I own. Ownership is enforced server-side.
export const startAssessment = async (propertyId) =>
  apiPost("/api/security/assessments/", { property_id: propertyId });

// Active/pending protection records attached to my properties.
export const getMySecurity = async () => apiGet("/api/dashboard/my-security/");

export const getSecurityPlans = async () => apiGet("/api/security/plans/");

// ------------------------------------------------------------
// ADMIN - assessment inspection queue
//
// Legal/ops staff move an assessment through
//   requested -> scheduled -> in_progress -> completed (or cancelled)
// The backend enforces IsAdminRole - a non-admin call is rejected 403.
// ------------------------------------------------------------

export const getAdminAssessments = async (statusFilter = "") =>
  apiGet(
    statusFilter
      ? `/api/security/assessments/admin/?status=${encodeURIComponent(statusFilter)}`
      : "/api/security/assessments/admin/",
  );

export const decideAssessment = async (assessmentId, payload) =>
  apiPost(`/api/security/assessments/${assessmentId}/decision/`, payload);
