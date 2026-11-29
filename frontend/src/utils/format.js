// ============================================================
// HOMLYO - shared display formatting
//
// One place for money, dates and small response helpers that used to be
// copy-pasted into ~15 components.
//
// Money: every price in HOMLYO is stored and charged in INR. formatINR is
// the canonical display; formatConverted is an optional, clearly
// "indicative" conversion for international visitors and never replaces
// the INR figure.
//
// Dates: the API returns UTC timestamps (ISO strings ending in "Z") and
// plain calendar dates ("2026-11-05"). Timestamps are shown in the user's
// chosen time zone (Profile) or the browser's zone; calendar dates are
// shown as-is - they mean the same day everywhere.
// ============================================================

import { API_BASE_URL } from "./constants";
import { getDisplayTimeZone } from "./preferences";

const DATE_LOCALE = "en-IN"; // unambiguous "05 Nov 2026" everywhere

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const moneyFormatters = new Map();

/** "₹50,00,000" - canonical INR display (Indian digit grouping). */
export const formatINR = (n) => inrFormatter.format(Number(n || 0));

/** Format an amount in any ISO currency (payments may carry one). */
export const formatMoney = (n, currency = "INR") => {
  const code = (currency || "INR").toUpperCase();
  if (code === "INR") return formatINR(n);
  if (!moneyFormatters.has(code)) {
    moneyFormatters.set(
      code,
      new Intl.NumberFormat("en", { style: "currency", currency: code, maximumFractionDigits: 0 })
    );
  }
  return moneyFormatters.get(code).format(Number(n || 0));
};

/** "₹1.25 Cr" / "₹45 L" - the way Indian listings are usually quoted. */
export const formatINRShort = (n) => {
  const v = Number(n || 0);
  if (v >= 1e7) return `₹${trimZeros((v / 1e7).toFixed(2))} Cr`;
  if (v >= 1e5) return `₹${trimZeros((v / 1e5).toFixed(2))} L`;
  return formatINR(v);
};

const trimZeros = (s) => s.replace(/\.?0+$/, "");

/**
 * Indicative conversion of an INR amount. `rate` = units of `currency` per
 * 1 INR (from /api/properties/properties/exchange-rates/). Returns "" when
 * no usable rate exists, so callers can simply not render it.
 */
export const formatConverted = (inrAmount, currency, rate) => {
  const r = Number(rate);
  if (!currency || currency === "INR" || !Number.isFinite(r) || r <= 0) return "";
  return `≈ ${formatMoney(Number(inrAmount || 0) * r, currency)}`;
};

// ------------------------------------------------------------
// dates
// ------------------------------------------------------------

const isDateOnly = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

const toDate = (v) => {
  if (!v) return null;
  const d = isDateOnly(v) ? new Date(`${v}T00:00:00Z`) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** "05 Nov 2026". Calendar dates are never shifted by time zone. */
export const formatDate = (v, { timeZone } = {}) => {
  const d = toDate(v);
  if (!d) return "—";
  return d.toLocaleDateString(DATE_LOCALE, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: isDateOnly(v) ? "UTC" : timeZone || getDisplayTimeZone(),
  });
};

/** "05 Nov 2026, 04:30 pm GMT" in the user's display time zone. */
export const formatDateTime = (v, { timeZone, withYear = true } = {}) => {
  const d = toDate(v);
  if (!d) return "—";
  return d.toLocaleString(DATE_LOCALE, {
    day: "2-digit",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timeZone || getDisplayTimeZone(),
    timeZoneName: "short",
  });
};

/**
 * Appointment slot at an Indian property: the API sends a calendar date and
 * wall-clock times in `timeZone` (always "Asia/Kolkata").
 * Returns { primary: "10:00 – 11:00 IST", local: "05:30 – 06:30 GMT" | "" }.
 */
export const formatAppointment = (date, start, end, timeZone = "Asia/Kolkata") => {
  if (!date || !start) return { primary: "—", local: "" };
  const hm = (t) => (t || "").slice(0, 5);
  const primary = `${hm(start)}${end ? ` – ${hm(end)}` : ""} IST`;
  const viewerZone = getDisplayTimeZone();
  if (!viewerZone || viewerZone === timeZone || timeZone !== "Asia/Kolkata") {
    return { primary, local: "" };
  }
  // IST is a fixed UTC+05:30 offset (no DST), so the instant is exact.
  const at = (t) => new Date(`${date}T${hm(t)}:00+05:30`);
  const fmt = (t, zone = true) =>
    at(t).toLocaleTimeString(DATE_LOCALE, {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: viewerZone,
      ...(zone ? { timeZoneName: "short" } : {}),
    });
  const local = end ? `${fmt(start, false)} – ${fmt(end)}` : fmt(start);
  return { primary, local };
};

// ------------------------------------------------------------
// small API helpers
// ------------------------------------------------------------

/** DRF list responses are either an array or a paginated {results}. */
export const asList = (d) => (Array.isArray(d) ? d : d?.results || d?.data || []);

/** Absolute URL for a media path the API returned. */
export const mediaUrl = (img) =>
  !img ? null : img.startsWith("http") ? img : `${API_BASE_URL}${img}`;

/** Today's date in India as "YYYY-MM-DD" (appointments are booked in IST). */
export const todayInIndia = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
