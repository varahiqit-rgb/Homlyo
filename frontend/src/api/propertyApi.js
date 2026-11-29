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
export const getPropertyPreviews = async () =>
  apiGet("/api/properties/properties/preview/", { authenticated: false });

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
