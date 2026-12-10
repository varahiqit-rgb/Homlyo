// ============================================================
// HOMLYO calculators - pure functions (no UI), unit-tested in calc.test.js.
// All results are estimates for planning. They never replace a
// registrar's assessment or professional advice.
// ============================================================

const n = (v) => {
  const x = typeof v === "string" ? Number(v.replace(/,/g, "")) : Number(v);
  return Number.isFinite(x) ? x : NaN;
};

/** Gross and net rental yield (%). */
export function rentalYield({ price, monthlyRent, annualCosts = 0, vacancyMonths = 0 }) {
  const P = n(price);
  const R = n(monthlyRent);
  if (!(P > 0) || !(R >= 0)) return null;
  const vac = Math.min(Math.max(n(vacancyMonths) || 0, 0), 12);
  const grossAnnual = R * 12;
  const netAnnual = R * (12 - vac) - (n(annualCosts) || 0);
  return {
    gross: (grossAnnual / P) * 100,
    net: (netAnnual / P) * 100,
    grossAnnual,
    netAnnual,
    paybackYears: netAnnual > 0 ? P / netAnnual : null,
  };
}

// Area units -> square feet. Standard units are exact; regional units
// vary by state, so each carries the convention used and the UI says so.
export const AREA_UNITS = Object.freeze([
  { key: "sqft", label: "Square feet (sq.ft)", sqft: 1 },
  { key: "sqm", label: "Square metres (sq.m)", sqft: 10.7639104 },
  { key: "sqyd", label: "Square yards / gaj (sq.yd)", sqft: 9 },
  { key: "acre", label: "Acre", sqft: 43560 },
  { key: "hectare", label: "Hectare", sqft: 107639.104 },
  { key: "cent", label: "Cent", sqft: 435.6 },
  { key: "ground", label: "Ground (Tamil Nadu)", sqft: 2400, regional: true },
  { key: "guntha", label: "Guntha (Maharashtra, Karnataka, Telangana)", sqft: 1089, regional: true },
  { key: "bigha_up", label: "Bigha (Uttar Pradesh, pucca)", sqft: 27000, regional: true },
  { key: "marla", label: "Marla (Punjab, Haryana)", sqft: 272.25, regional: true },
  { key: "kanal", label: "Kanal (Punjab, Haryana)", sqft: 5445, regional: true },
]);

export function convertArea(value, from, to) {
  const v = n(value);
  const a = AREA_UNITS.find((u) => u.key === from);
  const b = AREA_UNITS.find((u) => u.key === to);
  if (!(v >= 0) || !a || !b) return null;
  return (v * a.sqft) / b.sqft;
}

/** Price per unit area, and the price for another size at the same rate. */
export function pricePerArea({ price, area, targetArea }) {
  const P = n(price);
  const A = n(area);
  if (!(P > 0) || !(A > 0)) return null;
  const rate = P / A;
  const T = n(targetArea);
  return { rate, targetPrice: T > 0 ? rate * T : null };
}

/**
 * Stamp duty + registration estimate from user-confirmed rates.
 * value = the higher of agreement value and government guideline value
 * (the duty is normally charged on the higher of the two).
 * regCap: optional fixed maximum registration fee in rupees.
 */
export function stampDuty({ agreementValue, guidelineValue = 0, dutyPct, regPct, regCap = null, otherPct = 0 }) {
  const base = Math.max(n(agreementValue) || 0, n(guidelineValue) || 0);
  if (!(base > 0) || !(n(dutyPct) >= 0) || !(n(regPct) >= 0)) return null;
  const duty = (base * n(dutyPct)) / 100;
  let reg = (base * n(regPct)) / 100;
  if (regCap !== null && regCap !== "" && n(regCap) >= 0) reg = Math.min(reg, n(regCap));
  const other = (base * (n(otherPct) || 0)) / 100;
  return { base, duty, registration: reg, other, total: duty + reg + other };
}

// ---------------------------------------------------------------- format
export function inr(value, { decimals = 0 } = {}) {
  const v = Number(value);
  if (!Number.isFinite(v)) return "—";
  return `₹${v.toLocaleString("en-IN", { maximumFractionDigits: decimals, minimumFractionDigits: decimals })}`;
}

/** ₹ in lakh / crore words for large amounts (₹85.4 lakh, ₹1.25 crore). */
export function inrWords(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return "—";
  if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(2).replace(/\.?0+$/, "")} crore`;
  if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(2).replace(/\.?0+$/, "")} lakh`;
  return inr(v);
}
