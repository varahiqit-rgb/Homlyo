// ============================================================
// HOMLYO official public contact number - the one place it is defined.
//
// Shown only in public contact places (site footer, Support page, the
// homepage "Talk to HOMLYO" card, the Not found page). It is also the HOMLYO
// WhatsApp Business number (HOMLYO_WHATSAPP below).
// No e-mail address is published here on purpose.
// ============================================================

export const HOMLYO_PHONE = Object.freeze({
  /** As people read and dial it in India. */
  display: "+91 83281 43084",
  /** Local 10-digit form. */
  local: "8328143084",
  /** For href="tel:..." - international format works from any phone. */
  tel: "+918328143084",
});

export const HOMLYO_PHONE_HREF = `tel:${HOMLYO_PHONE.tel}`;

// HOMLYO WhatsApp Business number, used for wa.me links (public support
// buttons and admin follow-up messages). Set VITE_HOMLYO_WHATSAPP_NUMBER
// (digits, country code first) in frontend/.env.*; it falls back to the
// official number above. A wa.me link only opens WhatsApp with a draft
// message: the person still reviews it and presses Send themselves.
const WHATSAPP_DIGITS =
  String(import.meta.env?.VITE_HOMLYO_WHATSAPP_NUMBER ?? "").replace(/\D/g, "") ||
  HOMLYO_PHONE.tel.replace(/\D/g, "");

export const HOMLYO_WHATSAPP = Object.freeze({
  /** Digits only, country code first - the form wa.me expects. */
  number: WHATSAPP_DIGITS,
  /** As people read it. */
  display:
    WHATSAPP_DIGITS.length === 12 && WHATSAPP_DIGITS.startsWith("91")
      ? `+91 ${WHATSAPP_DIGITS.slice(2, 7)} ${WHATSAPP_DIGITS.slice(7)}`
      : `+${WHATSAPP_DIGITS}`,
});
