import { describe, it, expect } from "vitest";

import {
  SEARCH_MAX_LENGTH,
  clearPendingSearch,
  normalizeSearchQuery,
  peekPendingSearch,
  searchQueryError,
  stashPendingSearch,
} from "./propertySearch";

describe("normalizeSearchQuery", () => {
  it("trims, collapses whitespace and removes control characters", () => {
    expect(normalizeSearchQuery("  Whitefield \t\n  Bengaluru  ")).toBe("Whitefield Bengaluru");
    expect(normalizeSearchQuery("Goa\u0000\u0007 beach")).toBe("Goa beach");
    expect(normalizeSearchQuery(null)).toBe("");
  });

  it("keeps punctuation and non-Latin text as typed", () => {
    expect(normalizeSearchQuery("St. John's Rd & 5th Cross / 100%")).toBe(
      "St. John's Rd & 5th Cross / 100%"
    );
    expect(normalizeSearchQuery("बेंगलुरु <script>")).toBe("बेंगलुरु <script>");
  });

  it("caps the length", () => {
    expect(normalizeSearchQuery("x".repeat(500))).toHaveLength(SEARCH_MAX_LENGTH);
  });
});

describe("searchQueryError", () => {
  it.each([
    ["", true],
    ["a", true],
    ["!!", true],
    ["%_*", true],
    ["Pune", false],
    ["560", false],
    ["बेंगलुरु", false],
    ["St. John's & Co.", false],
  ])("%j -> error: %s", (q, isError) => {
    expect(Boolean(searchQueryError(q))).toBe(isError);
  });
});

describe("pending search hand-off", () => {
  it("round-trips, does not consume on peek, and clears", () => {
    stashPendingSearch("Indiranagar");
    expect(peekPendingSearch()).toBe("Indiranagar");
    expect(peekPendingSearch()).toBe("Indiranagar");
    clearPendingSearch();
    expect(peekPendingSearch()).toBe("");
  });

  it("ignores malformed or stale entries", () => {
    window.sessionStorage.setItem("homlyo_pending_property_search", "{not json");
    expect(peekPendingSearch()).toBe("");
    window.sessionStorage.setItem(
      "homlyo_pending_property_search",
      JSON.stringify({ q: "Old", at: Date.now() - 2 * 60 * 60 * 1000 })
    );
    expect(peekPendingSearch()).toBe("");
  });
});
