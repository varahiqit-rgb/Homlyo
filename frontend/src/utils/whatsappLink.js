// ============================================================
// Lightweight wa.me link helpers for the public site (no phone-number
// library, so the public pages' first load stays small). Full validation of
// customer numbers lives in utils/whatsapp.js (admin only).
//
// A wa.me link only opens WhatsApp with a draft: nothing is sent until the
// person presses Send in WhatsApp.
// ============================================================

import { HOMLYO_WHATSAPP } from "../constants/contact";

/**
 * https://wa.me/<digits>?text=<encoded message> for a number that is
 * already in international form ("+919876543210" or "919876543210"), or ""
 * when it is not 8-15 digits or is masked ("+91******3210").
 */
export function waMeUrl(international, message = "") {
  const text = String(international ?? "").trim();
  if (!text || /[^\d\s()+.-]/.test(text)) return "";
  const digits = text.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return "";
  const body = String(message ?? "");
  return body.trim()
    ? `https://wa.me/${digits}?text=${encodeURIComponent(body)}`
    : `https://wa.me/${digits}`;
}

/** Default draft for the public "WhatsApp HOMLYO" buttons. */
export const SUPPORT_WHATSAPP_MESSAGE =
  "Hello HOMLYO, I'd like some help with buying, selling, renting or verifying a property.";

/** wa.me link to HOMLYO's WhatsApp Business number. */
export const supportWhatsAppUrl = (message = SUPPORT_WHATSAPP_MESSAGE) =>
  waMeUrl(HOMLYO_WHATSAPP.number, message);

export { HOMLYO_WHATSAPP };
