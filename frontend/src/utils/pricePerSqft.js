// ============================================================
// Price per sq.ft of ONE listing: its own asking price divided by its own
// area. Rates differ from city to city and locality to locality, so the
// rate is worked out per property and shown on every listing (cards,
// property page, compare, similar listings) instead of as one site-wide
// figure.
//
//   sale -> asking price / area           ("₹6,820 / sq.ft")
//   rent -> monthly rent / area           ("₹38 / sq.ft / month")
//   anything else (lease lump sums, personal use) -> no rate
//
// `area` is the listing's primary area in sq.ft (built-up area for
// buildings, land area for plots), as stored by the backend.
// ============================================================

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** { rate, unit, perMonth } for a listing, or null when it can't be worked out. */
export function pricePerSqft(p) {
  if (!p) return null;
  const price = num(p.price);
  const area = num(p.area);
  if (!price || !area) return null;
  const purpose = String(p.purpose || "").toLowerCase();
  if (purpose !== "sale" && purpose !== "rent") return null;
  const raw = price / area;
  // Rents per sq.ft are small numbers: keep one decimal below ₹100.
  const rate = purpose === "rent" && raw < 100 ? Math.round(raw * 10) / 10 : Math.round(raw);
  return { rate, perMonth: purpose === "rent", unit: purpose === "rent" ? "/ sq.ft / month" : "/ sq.ft" };
}

/** "₹6,820 / sq.ft" or null. */
export function formatPricePerSqft(p) {
  const r = pricePerSqft(p);
  if (!r) return null;
  return `₹${r.rate.toLocaleString("en-IN", { maximumFractionDigits: 1 })} ${r.unit}`;
}

/** The plain-language explanation shown next to every rate. */
export const PER_SQFT_EXPLAINER =
  "Price per sq.ft is this property’s asking price divided by its area. It lets you compare homes of " +
  "different sizes fairly. Rates change from city to city and even between localities, so every " +
  "listing shows its own rate. Compare it with other listings in the same locality, not with a " +
  "different city. It is worked out from what the lister entered; it is not a valuation.";
