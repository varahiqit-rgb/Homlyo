// ============================================================
// HOMLYO - safe localStorage wrappers
//
// Every access is guarded: private-browsing / disabled storage /
// thumbnail contexts can make localStorage throw. Callers get a safe
// default instead of an exception.
// ============================================================

export const safeGet = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const safeSet = (key, value) => {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

export const safeRemove = (key) => {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
};

export const safeSessionGet = (key) => {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

export const safeSessionSet = (key, value) => {
  try {
    window.sessionStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

export const safeSessionRemove = (key) => {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
};

export const parseJSON = (raw, fallback = null) => {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

/**
 * Read the payload stashed by `navigateTo(page, payload)` (e.g. a
 * property id passed to the details page). Consumes it once; after that
 * (e.g. on a page refresh) it falls back to the payload App.jsx stored in
 * the current browser-history entry.
 */
export const readNavPayload = () => {
  const raw = safeSessionGet("homlyo_nav_payload");
  if (raw == null) {
    try {
      const fromHistory = window.history?.state?.payload;
      return fromHistory === undefined ? null : fromHistory;
    } catch {
      return null;
    }
  }
  safeSessionRemove("homlyo_nav_payload");
  return parseJSON(raw, raw);
};
