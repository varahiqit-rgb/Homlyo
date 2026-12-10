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

/**
 * Keep a search for the Property Finder. `category` (optional) is a
 * marketplace category key (constants/categories.js), e.g. "rent".
 */
export const stashPendingSearch = (query, category = "", params = "") =>
  safeSessionSet(
    PENDING_KEY,
    JSON.stringify({
      q: query || "",
      ...(category ? { category } : {}),
      // Extra Finder filters as a query string (e.g. "property_type=villa").
      ...(params ? { params: String(params).slice(0, 1000) } : {}),
      at: Date.now(),
    }),
  );

/**
 * Keep a whole Finder query string (e.g. from a shared /properties?... link
 * opened while signed out) so it can run after sign-in.
 */
export const stashPendingQueryString = (search) => {
  const params = new URLSearchParams(search || "");
  const q = params.get("q") || "";
  const category = params.get("category") || "";
  params.delete("q");
  params.delete("category");
  stashPendingSearch(normalizeSearchQuery(q), category, params.toString());
};

const freshPending = () => {
  const saved = parseJSON(safeSessionGet(PENDING_KEY), null);
  if (!saved || typeof saved !== "object") return null;
  if (!(Date.now() - Number(saved.at) < PENDING_TTL_MS)) return null;
  return saved;
};

/** The stashed query if it is still fresh, else "". Does not remove it. */
export const peekPendingSearch = () => {
  const saved = freshPending();
  if (!saved || typeof saved.q !== "string") return "";
  return normalizeSearchQuery(saved.q);
};

/** The stashed category key if still fresh and known, else "". */
export const peekPendingCategory = (isKnown = () => true) => {
  const saved = freshPending();
  const key = saved && typeof saved.category === "string" ? saved.category : "";
  return key && isKnown(key) ? key : "";
};

/**
 * The whole stashed search as a query string (q, category and any extra
 * filters), or "" when nothing fresh is stashed. Does not remove it.
 * Callers validate every value (constants/finder.js parseFilters).
 */
export const peekPendingQueryString = () => {
  const saved = freshPending();
  if (!saved) return "";
  const params = new URLSearchParams(typeof saved.params === "string" ? saved.params : "");
  const q = typeof saved.q === "string" ? normalizeSearchQuery(saved.q) : "";
  if (q) params.set("q", q);
  if (typeof saved.category === "string" && saved.category) params.set("category", saved.category);
  return params.toString();
};

export const clearPendingSearch = () => safeSessionRemove(PENDING_KEY);
