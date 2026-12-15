// ============================================================
// HOMLYO official public contact number - the one place it is defined.
//
// Shown only in public contact places (site footer, Support page, the
// homepage "Talk to HOMLYO" card, the Not found page). It is a voice line:
// do not present it as WhatsApp unless WhatsApp is set up for this number.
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
