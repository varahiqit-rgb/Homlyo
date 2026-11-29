// ============================================================
// HOMLYO - security visits / inspections API
//
// Owners: their own visits (with report + private photos).
// Security team (admin / security_executive): schedule, reschedule,
// complete with a report, cancel, upload photos. Every action is
// enforced server-side (security/visits.py).
// ============================================================

import { apiGet, apiPatch, apiPost, fetchAuthedBlobUrl } from "./api";

export const getMyVisits = async () => apiGet("/api/security/visits/");

export const getStaffActiveOrders = async () => apiGet("/api/security/staff/orders/");

export const getStaffVisits = async (status = "") =>
  apiGet(`/api/security/staff/visits/${status ? `?status=${status}` : ""}`);

export const scheduleVisit = async (orderId, payload) =>
  apiPost(`/api/security/orders/${orderId}/visits/`, payload);

export const updateVisit = async (visitId, payload) =>
  apiPatch(`/api/security/visits/${visitId}/`, payload);

export const uploadVisitPhoto = async (visitId, file, caption = "") => {
  const form = new FormData();
  form.append("image", file);
  if (caption) form.append("caption", caption);
  return apiPost(`/api/security/visits/${visitId}/photos/`, form);
};

// Photos are private: fetched with the bearer token and opened as a blob.
export const openVisitPhoto = async (photo) => {
  const url = await fetchAuthedBlobUrl(photo.download_url);
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
