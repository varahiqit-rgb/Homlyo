// ============================================================
// Home Page hero search -> Properties page hand-off.
//
// Browsing listings is a signed-in feature in this app (the Properties page
// is behind <RequireAuth>), so a guest's search has to survive the sign-in
// (or registration) flow. The cleaned query is kept in sessionStorage under
// its own key - not the shared `homlyo_nav_payload` key, which other pages
// read as a property id - and the Properties page picks it up on arrival
// and passes it to the server as its existing `q` filter.
// ============================================================

import { parseJSON, safeSessionGet, safeSessionRemove, safeSessionSet } from "./storage";

const PENDING_KEY = "homlyo_pending_property_search";

// A search the visitor abandoned (closed the sign-in prompt, wandered off)
// must not resurface much later as an unexplained filter.
const PENDING_TTL_MS = 30 * 60 * 1000;

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 100;

/**
 * Tidy what was typed: control characters become spaces, runs of
 * whitespace collapse, ends are trimmed, and the length is capped.
 * Everything else (accents, Devanagari, punctuation such as "&", "/",
 * "'", "%") is kept: the server matches it as plain text.
 */
export const normalizeSearchQuery = (raw) =>
  String(raw ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SEARCH_MAX_LENGTH);

/** "" when the (normalized) query is usable, otherwise a message to show. */
export const searchQueryError = (query) => {
  if (!query) return "Enter a city, area or keyword to search.";
  if (query.length < SEARCH_MIN_LENGTH) {
    return `Enter at least ${SEARCH_MIN_LENGTH} characters to search.`;
  }
  // Only punctuation/symbols - nothing the listings could match on.
  if (!/[\p{L}\p{N}]/u.test(query)) return "Enter a city, area or keyword to search.";
  return "";
};

export const stashPendingSearch = (query) =>
  safeSessionSet(PENDING_KEY, JSON.stringify({ q: query, at: Date.now() }));

/** The stashed query if it is still fresh, else "". Does not remove it. */
export const peekPendingSearch = () => {
  const saved = parseJSON(safeSessionGet(PENDING_KEY), null);
  if (!saved || typeof saved.q !== "string") return "";
  if (!(Date.now() - Number(saved.at) < PENDING_TTL_MS)) return "";
  return normalizeSearchQuery(saved.q);
};

export const clearPendingSearch = () => safeSessionRemove(PENDING_KEY);
