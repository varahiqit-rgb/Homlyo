import {
  apiGet,
  apiPost,
  apiPut,
  apiPatch,
  apiDelete,
} from "./api";

// List properties. `query` is a raw query string (e.g. "mine=1").
// The backend's get_queryset decides which rows the caller may see.
export const getProperties = async (query = "") => {
  const url = query
    ? `/api/properties/properties/?${query}`
    : "/api/properties/properties/";
  return apiGet(url);
};

export const getPropertyDetails = async (propertyId) =>
  apiGet(`/api/properties/properties/${propertyId}/`);

// Public, unauthenticated Home Page preview cards - real marketplace data,
// no owner identity, no contact info. Used only by the Home page.
// Optional: { category } (constants/categories.js) and { limit } (6 or 12).
export const getPropertyPreviews = async ({ category, limit } = {}) => {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (limit) params.set("limit", String(limit));
  const qs = params.toString();
  return apiGet(`/api/properties/properties/preview/${qs ? `?${qs}` : ""}`, {
    authenticated: false,
  });
};

// Public: Home Page "Recently listed" - the newest listings overall and the
// newest five per category that has listings, in one cached response.
export const getRecentListings = async () =>
  apiGet("/api/properties/properties/recent/", { authenticated: false });

// Public: the marketplace categories with live listing counts.
export const getPropertyCategories = async () =>
  apiGet("/api/properties/properties/categories/", { authenticated: false });

// Indian states/UTs with listing counts and the cities that have listings
// (marketplace filters). Public and cached server-side; fetched once per
// page load here.
let locationsPromise = null;
export const getPropertyLocations = () => {
  if (!locationsPromise) {
    locationsPromise = apiGet("/api/properties/properties/locations/", {
      authenticated: false,
    }).catch((err) => {
      locationsPromise = null; // allow a retry later
      throw err;
    });
  }
  return locationsPromise;
};

// Create a listing. Pass a FormData when an image is included so the
// request goes out as multipart/form-data (the api layer detects this).
export const createProperty = async (propertyData) =>
  apiPost("/api/properties/properties/", propertyData);

export const updateProperty = async (propertyId, propertyData) =>
  apiPut(`/api/properties/properties/${propertyId}/`, propertyData);

export const patchProperty = async (propertyId, propertyData) =>
  apiPatch(`/api/properties/properties/${propertyId}/`, propertyData);

export const deleteProperty = async (propertyId) =>
  apiDelete(`/api/properties/properties/${propertyId}/`);

// Login-gated "contact owner" message. HOMLYO relays it via notification +
// email - neither party's phone/email is ever exchanged directly.
export const contactPropertyOwner = async (propertyId, message) =>
  apiPost(`/api/properties/properties/${propertyId}/contact/`, { message });

// Admin-only verification transition. `action` is one of:
//   start_review | documents_received | request_correction | approve | reject
// The backend enforces IsAdminRole - a non-admin call is rejected 403, and
// only the backend actually applies the state change.
export const verifyProperty = async (propertyId, action, reason = "") =>
  apiPost(`/api/properties/properties/${propertyId}/verify/`, { action, reason });

// ------------------------------------------------------------
// VERIFICATION MODULE
// ------------------------------------------------------------

// Full verification view for the owner/admin: derived timeline + documents
// + current state. The timeline is computed server-side - the frontend only
// renders it and can never advance a step.
export const getPropertyVerification = async (propertyId) =>
  apiGet(`/api/properties/properties/${propertyId}/verification/`);

export const getPropertyDocuments = async (propertyId) =>
  apiGet(`/api/properties/properties/${propertyId}/documents/`);

// `formData` must be a FormData with `doc_type` + `file`; the api layer
// sends it as multipart automatically.
export const uploadPropertyDocument = async (propertyId, formData) =>
  apiPost(`/api/properties/properties/${propertyId}/documents/`, formData);

// Owner (re)submits after a rejection / correction request. Backend moves
// the property back to `pending` - it never sets it verified.
export const submitPropertyForVerification = async (propertyId) =>
  apiPost(`/api/properties/properties/${propertyId}/submit/`, {});

// Admin-only: set one document's review status + note.
export const reviewPropertyDocument = async (propertyId, docId, payload) =>
  apiPatch(
    `/api/properties/properties/${propertyId}/documents/${docId}/review/`,
    payload,
  );

// ------------------------------------------------------------
// ENQUIRIES (stored "contact owner" messages - Homlyo-2 Phase 3)
// ------------------------------------------------------------

// Only the caller's own enquiries (sent or received) are ever returned.
// `query` is a raw query string: box=received|sent, status, q, page.
export const getEnquiries = async (query = "") =>
  apiGet(`/api/properties/enquiries/${query ? `?${query}` : ""}`);

export const getEnquiryCounts = async () => apiGet("/api/properties/enquiries/counts/");

// Recipient (listing owner) only: "new" | "read" | "closed".
export const setEnquiryStatus = async (enquiryId, status) =>
  apiPatch(`/api/properties/enquiries/${enquiryId}/`, { status });

// -- Homlyo-2 Phase 4 ----------------------------------------------------

// Opt-in verification: owner only, needs the required documents uploaded.
export const requestVerification = async (propertyId) =>
  apiPost(`/api/properties/properties/${propertyId}/request-verification/`, { confirm: true });

// Gallery photos and floor plans (cover photo stays Property.image).
export const getPropertyImages = async (propertyId) =>
  apiGet(`/api/properties/properties/${propertyId}/images/`);

export const uploadPropertyImage = async (propertyId, file, { kind = "photo", caption = "" } = {}) => {
  const body = new FormData();
  body.append("image", file);
  body.append("kind", kind);
  if (caption) body.append("caption", caption);
  return apiPost(`/api/properties/properties/${propertyId}/images/`, body);
};

export const deletePropertyImage = async (propertyId, imageId) =>
  apiDelete(`/api/properties/properties/${propertyId}/images/${imageId}/`);
