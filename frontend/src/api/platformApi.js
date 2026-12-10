// ============================================================
// HOMLYO platform services: site visits, listing reports, saved searches,
// callbacks, agent / builder profiles, and their admin queues.
// Every rule (who may see / change what) is enforced by the backend.
// ============================================================
import { apiDelete, apiGet, apiPatch, apiPost } from "./api";

const qs = (params = {}) => {
  const s = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
  ).toString();
  return s ? `?${s}` : "";
};

// -- Site visits -------------------------------------------------------
export const requestSiteVisit = (propertyId, body) =>
  apiPost(`/api/properties/properties/${propertyId}/visits/`, body);
export const getSiteVisits = (params) => apiGet(`/api/properties/visits/${qs(params)}`);
export const siteVisitAction = (id, action, body = {}) =>
  apiPost(`/api/properties/visits/${id}/${action}/`, body);

// -- Listing reports ---------------------------------------------------
export const reportListing = (propertyId, body) =>
  apiPost(`/api/properties/properties/${propertyId}/report/`, body);

// -- Saved searches ----------------------------------------------------
export const getSavedSearches = () => apiGet("/api/marketplace/saved-searches/");
export const createSavedSearch = (body) => apiPost("/api/marketplace/saved-searches/", body);
export const updateSavedSearch = (id, body) => apiPatch(`/api/marketplace/saved-searches/${id}/`, body);
export const deleteSavedSearch = (id) => apiDelete(`/api/marketplace/saved-searches/${id}/`);
export const markSavedSearchSeen = (id) => apiPost(`/api/marketplace/saved-searches/${id}/seen/`, {});

// -- Callbacks ---------------------------------------------------------
export const getCallbacks = (params) => apiGet(`/api/marketplace/callbacks/${qs(params)}`);
export const requestCallback = (body) => apiPost("/api/marketplace/callbacks/", body);
export const cancelCallback = (id) => apiPost(`/api/marketplace/callbacks/${id}/cancel/`, {});

// -- Agent / builder profile -------------------------------------------
export const getMyProfessional = () => apiGet("/api/marketplace/professional/");
export const createProfessional = (body) => apiPost("/api/marketplace/professional/", body);
export const updateProfessional = (body) => apiPatch("/api/marketplace/professional/", body);
export const uploadProfessionalDocument = (docType, file) => {
  const body = new FormData();
  body.append("doc_type", docType);
  body.append("file", file);
  return apiPost("/api/marketplace/professional/documents/", body);
};
export const deleteProfessionalDocument = (id) =>
  apiDelete(`/api/marketplace/professional/documents/${id}/`);
export const professionalDocumentUrl = (id) =>
  `/api/marketplace/professional/documents/${id}/download/`;
export const getPublicProfessional = (id) =>
  apiGet(`/api/marketplace/professionals/${id}/`, { authenticated: false });

// -- Admin queues ------------------------------------------------------
export const adminGetProfessionals = (params) => apiGet(`/api/marketplace/admin/professionals/${qs(params)}`);
export const adminReviewProfessional = (id, body) => apiPost(`/api/marketplace/admin/professionals/${id}/`, body);
export const adminGetListingReports = (params) => apiGet(`/api/marketplace/admin/listing-reports/${qs(params)}`);
export const adminUpdateListingReport = (id, body) => apiPatch(`/api/marketplace/admin/listing-reports/${id}/`, body);
export const adminGetCallbacks = (params) => apiGet(`/api/marketplace/admin/callbacks/${qs(params)}`);
export const adminUpdateCallback = (id, body) => apiPatch(`/api/marketplace/admin/callbacks/${id}/`, body);

// Listing insights (the caller's own listings) and public area statistics.
export const getListingInsights = () => apiGet("/api/properties/properties/insights/");
export const getAreaStats = (params) => apiGet(`/api/properties/properties/area-stats/${qs(params)}`, { authenticated: false });
export const getLocations = () => apiGet("/api/properties/properties/locations/", { authenticated: false });

// Admin: act on a reported listing (hold / ask_owner / release).
export const adminListingAction = (reportId, body) =>
  apiPost(`/api/marketplace/admin/listing-reports/${reportId}/`, body);

/** Every visible match with a map position (capped server-side). */
export const getMapPins = (query = "") =>
  apiGet(`/api/properties/properties/map-pins/${query ? `?${query}` : ""}`, { authenticated: false });
