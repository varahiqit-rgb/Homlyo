// ============================================================
// Phone numbers for "Call" links (tel:).
//
// Members' numbers reach the admin pages in the form each form stores them:
//   * home-page enquiries keep digits only: an Indian number is its 10-digit
//     national number, any other country is country code + number with the
//     "+" removed (e.g. "447911123456");
//   * callback requests keep what was typed (10-15 digits, optional "+").
// A tel: link built from those raw values dials the wrong number: a phone
// reads "447911123456" as a 12-digit local number. telHref() returns the
// full international form so the dialer always gets the intended number.
//
// Note: a tel: link only opens the device's phone app with the number
// filled in. It does not place or connect the call itself.
// ============================================================

const INDIA = "91";

/** "+919876543210" (E.164) for a stored number, or "" when it isn't one. */
export function toE164(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const plus = text.startsWith("+");
  const digits = text.replace(/\D/g, "");
  if (plus) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : "";
  if (digits.length === 10) return `+${INDIA}${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+${INDIA}${digits.slice(1)}`;
  // Longer numbers already carry their country code (stored without "+").
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`;
  return "";
}

/** href for a Call link, or "" when the number can't be dialled reliably. */
export const telHref = (raw) => {
  const e164 = toE164(raw);
  return e164 ? `tel:${e164}` : "";
};

/** Readable form: "+91 98765 43210" for India, "+<digits>" otherwise. */
export function formatPhone(raw) {
  const e164 = toE164(raw);
  if (!e164) return String(raw ?? "").trim();
  if (e164.startsWith(`+${INDIA}`) && e164.length === 13) {
    return `+91 ${e164.slice(3, 8)} ${e164.slice(8)}`;
  }
  return e164;
}
