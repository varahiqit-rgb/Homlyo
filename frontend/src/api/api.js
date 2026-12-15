// ============================================================
// HOMLYO - COMMON API HELPER
//
// One place for: base URL, auth headers, JSON handling, secure error
// handling, and transparent access-token refresh on 401.
// ============================================================

import {
  API_BASE_URL as BASE_URL,
  IS_DEV,
  STORAGE_KEYS,
  AUTH_LOGOUT_EVENT,
} from "../utils/constants";
import { safeGet, safeSet, safeRemove } from "../utils/storage";

export const API_BASE_URL = BASE_URL;

// ------------------------------------------------------------
// TOKEN STORAGE
// ------------------------------------------------------------

export const getAccessToken = () => safeGet(STORAGE_KEYS.access);
export const getRefreshToken = () => safeGet(STORAGE_KEYS.refresh);

export const setTokens = ({ access, refresh } = {}) => {
  if (access) safeSet(STORAGE_KEYS.access, access);
  if (refresh) safeSet(STORAGE_KEYS.refresh, refresh);
};

export const clearAuthData = () => {
  Object.values(STORAGE_KEYS).forEach((key) => {
    if (key !== STORAGE_KEYS.verificationEmail) safeRemove(key);
  });
  safeRemove("profile_image");
  // An unfinished listing draft (AddProperty) belongs to this session only.
  safeRemove("homlyo_listing_draft_v1");
};

// Broadcast an unrecoverable auth failure so the AuthProvider can react.
const emitLogout = () => {
  clearAuthData();
  try {
    window.dispatchEvent(new CustomEvent(AUTH_LOGOUT_EVENT));
  } catch {
    /* SSR / non-browser */
  }
};

// ------------------------------------------------------------
// HEADERS
// ------------------------------------------------------------

export const buildHeaders = (authenticated = true, customHeaders = {}) => {
  const headers = { ...customHeaders };

  // Only set JSON content-type when we are not sending FormData.
  if (!("Content-Type" in headers) && !headers.__formData) {
    headers["Content-Type"] = "application/json";
  }
  delete headers.__formData;

  const token = getAccessToken();
  if (authenticated && token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
};

// ------------------------------------------------------------
// SECURE LOGGING
// ------------------------------------------------------------

const logError = (label, error) => {
  // In production the browser console stays quiet; in dev we log the
  // message only - never full response bodies / tokens.
  if (IS_DEV) {
    // eslint-disable-next-line no-console
    console.warn(`[api] ${label}: ${error?.message || error}`);
  }
};

// ------------------------------------------------------------
// TOKEN REFRESH (single-flight)
// ------------------------------------------------------------

let refreshPromise = null;

// The refresh request never reached the server (offline, DNS, server
// restarting). The session may be perfectly valid, so this must NOT log the
// user out: the request fails with a connection error and can be retried.
const REFRESH_UNREACHABLE = Symbol("refresh-unreachable");

const refreshAccessToken = async () => {
  const refresh = getRefreshToken();
  if (!refresh) return null;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/accounts/token/refresh/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh }),
        });
        // Rate limited or a server/gateway error: the refresh token may be
        // perfectly valid, so keep the session and let the caller retry.
        if (res.status === 429 || res.status >= 500) {
          logError("token refresh temporarily unavailable", res.status);
          return REFRESH_UNREACHABLE;
        }
        if (!res.ok) {
          // Refresh tokens rotate and are blacklisted after use. If another
          // tab refreshed with the same token a moment earlier, ours is now
          // rejected - but that tab already stored a fresh pair in the shared
          // localStorage, so use it instead of logging everyone out.
          const latestRefresh = getRefreshToken();
          if (latestRefresh && latestRefresh !== refresh) {
            return getAccessToken();
          }
          return null;
        }
        const data = await res.json();
        if (data?.access) {
          setTokens({ access: data.access, refresh: data.refresh });
          return data.access;
        }
        return null;
      } catch (error) {
        logError("token refresh failed", error);
        return REFRESH_UNREACHABLE;
      } finally {
        // allow the next refresh cycle
        setTimeout(() => {
          refreshPromise = null;
        }, 0);
      }
    })();
  }
  return refreshPromise;
};

// ------------------------------------------------------------
// CORE REQUEST
// ------------------------------------------------------------

const NO_REFRESH_PATHS = [
  "/api/accounts/login/",
  "/api/accounts/token/refresh/",
  "/api/accounts/register/",
  "/api/accounts/verify-otp/",
  "/api/accounts/password-reset/",
];

const readBody = async (response) => {
  const contentType = response.headers.get("content-type") || "";
  try {
    if (contentType.includes("application/json")) {
      return await response.json();
    }
    const text = await response.text();
    return text || null;
  } catch {
    return null;
  }
};

export const apiRequest = async (endpoint, options = {}) => {
  const method = options.method || "GET";
  const authenticated = options.authenticated !== false;
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;

  const doFetch = async () => {
    const headers = buildHeaders(authenticated, {
      ...(options.headers || {}),
      ...(isFormData ? { __formData: true } : {}),
    });

    const config = { method, headers };
    if (options.body !== undefined && options.body !== null) {
      config.body = options.body;
    }

    return fetch(`${API_BASE_URL}${endpoint}`, config);
  };

  let response;
  try {
    response = await doFetch();
  } catch (error) {
    logError(`connection error ${endpoint}`, error);
    throw new Error("Unable to connect to the server. Please try again.");
  }

  // --- transparent refresh on 401 --------------------------------
  const refreshable =
    authenticated &&
    response.status === 401 &&
    !options.__retried &&
    !NO_REFRESH_PATHS.some((p) => endpoint.startsWith(p));

  if (refreshable) {
    const newAccess = await refreshAccessToken();
    if (newAccess === REFRESH_UNREACHABLE) {
      throw new Error("Unable to connect to the server. Please try again.");
    }
    if (newAccess) {
      return apiRequest(endpoint, { ...options, __retried: true });
    }
    emitLogout();
    // The session is gone. A read may still be public (listings, areas),
    // so try it once as a visitor instead of failing the whole page.
    if (method === "GET") {
      return apiRequest(endpoint, { ...options, authenticated: false, __retried: true });
    }
  } else if (response.status === 401 && authenticated) {
    emitLogout();
  }

  const data = await readBody(response);

  if (!response.ok) {
    const message =
      (data && (data.detail || data.message || data.error)) ||
      (typeof data === "string" ? data : null) ||
      `Request failed (${response.status}).`;

    const error = new Error(message);
    error.status = response.status;
    // Attach structured field errors (for form display) but nothing
    // sensitive is ever put here by the backend.
    error.data = data && typeof data === "object" ? data : undefined;
    throw error;
  }

  return data;
};

// ------------------------------------------------------------
// METHOD HELPERS
// ------------------------------------------------------------

export const apiGet = (endpoint, options = {}) =>
  apiRequest(endpoint, { ...options, method: "GET" });

export const apiPost = (endpoint, body = {}, options = {}) =>
  apiRequest(endpoint, {
    ...options,
    method: "POST",
    body: body instanceof FormData ? body : JSON.stringify(body),
  });

export const apiPut = (endpoint, body = {}, options = {}) =>
  apiRequest(endpoint, {
    ...options,
    method: "PUT",
    body: body instanceof FormData ? body : JSON.stringify(body),
  });

export const apiPatch = (endpoint, body = {}, options = {}) =>
  apiRequest(endpoint, {
    ...options,
    method: "PATCH",
    body: body instanceof FormData ? body : JSON.stringify(body),
  });

export const apiDelete = (endpoint, options = {}) =>
  apiRequest(endpoint, { ...options, method: "DELETE" });

// ------------------------------------------------------------
// AUTHENTICATED BINARY FETCH
//
// Private files (verification documents) are served only to the owner or a
// reviewer, so they can't be loaded via a plain <a href> - the bearer
// token has to be sent. This returns an object URL the caller must
// URL.revokeObjectURL() when done.
// ------------------------------------------------------------
export const fetchAuthedBlobUrl = async (absoluteOrPath) => {
  const url = absoluteOrPath.startsWith("http")
    ? absoluteOrPath
    : `${API_BASE_URL}${absoluteOrPath}`;
  const token = getAccessToken();
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const err = new Error("Unable to open this document.");
    err.status = res.status;
    throw err;
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
};

// ------------------------------------------------------------
// PAGINATION (DRF PageNumberPagination: { count, next, previous, results })
// ------------------------------------------------------------

// `next` links from DRF are absolute; turn them back into an API path so
// they go through apiRequest (auth header, refresh, error handling).
export const toApiPath = (absoluteOrPath) => {
  if (!absoluteOrPath) return null;
  if (absoluteOrPath.startsWith("/")) return absoluteOrPath;
  try {
    const url = new URL(absoluteOrPath);
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
};

/** Fetch every page of a list endpoint (bounded by maxPages). */
export const apiGetAllPages = async (endpoint, { maxPages = 20 } = {}) => {
  const rows = [];
  let path = endpoint;
  for (let page = 0; path && page < maxPages; page += 1) {
    const data = await apiGet(path);
    if (Array.isArray(data)) return data;
    rows.push(...(data?.results || []));
    path = toApiPath(data?.next);
  }
  return rows;
};
