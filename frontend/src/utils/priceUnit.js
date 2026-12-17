// ============================================================
// What a listing's price stands for, in words shown next to it.
//
//   sale  -> nothing (the asking price)
//   rent  -> "per month"                     (`price` is the monthly rent)
//   lease -> "lease amount for 36 months"    (`price` is the total lease
//            amount for the whole term; the term is optional, so without
//            it just "lease amount" — a lease is never assumed monthly)
// ============================================================

const months = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** "per month", "lease amount", "lease amount for 36 months" or "". */
export function priceUnit(p) {
  const purpose = String(p?.purpose || "").toLowerCase();
  if (purpose === "rent") return "per month";
  if (purpose === "lease") {
    const m = months(p.lease_duration_months);
    return m ? `lease amount for ${m} month${m === 1 ? "" : "s"}` : "lease amount";
  }
  return "";
}

/** Text to put straight after a formatted price: " / month", " lease amount…" or "". */
export function priceSuffix(p) {
  const purpose = String(p?.purpose || "").toLowerCase();
  if (purpose === "rent") return " / month";
  const unit = priceUnit(p);
  return unit ? ` ${unit}` : "";
}
