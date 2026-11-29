// ============================================================
// HOMLYO - per-device display preferences
//
// Time zone: the account's saved zone (Profile, synced from /me) wins;
// otherwise the browser's zone. Display currency: purely a per-device
// convenience; prices are always stored and charged in INR.
// ============================================================

import { safeGet, safeSet, safeRemove } from "./storage";

const TZ_KEY = "homlyo_timezone";
const CURRENCY_KEY = "homlyo_display_currency";
export const PREFERENCES_EVENT = "homlyo:preferences";

export const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

export const getSavedTimeZone = () => safeGet(TZ_KEY) || "";

export const getDisplayTimeZone = () => getSavedTimeZone() || browserTimeZone();

const announce = () => {
  try {
    window.dispatchEvent(new Event(PREFERENCES_EVENT));
  } catch {
    /* non-browser */
  }
};

export const setSavedTimeZone = (tz) => {
  if (tz) safeSet(TZ_KEY, tz);
  else safeRemove(TZ_KEY);
  announce();
};

export const getDisplayCurrency = () => safeGet(CURRENCY_KEY) || "INR";

export const setDisplayCurrency = (code) => {
  if (code && code !== "INR") safeSet(CURRENCY_KEY, code);
  else safeRemove(CURRENCY_KEY);
  announce();
};

/** Every IANA zone the browser knows (falls back to a short list). */
export const listTimeZones = () => {
  try {
    if (typeof Intl.supportedValuesOf === "function") return Intl.supportedValuesOf("timeZone");
  } catch {
    /* older browsers */
  }
  return [
    "Asia/Kolkata", "UTC", "Europe/London", "Europe/Berlin", "Asia/Dubai", "Asia/Singapore",
    "Asia/Tokyo", "Australia/Sydney", "America/New_York", "America/Chicago",
    "America/Los_Angeles", "America/Toronto",
  ];
};
