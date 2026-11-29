// Phone helpers shared by the phone input and forms.
// Uses libphonenumber-js "min" metadata (length rules) to keep the bundle
// small; the backend re-validates every number with the full metadata.

import { parsePhoneNumberFromString } from "libphonenumber-js/min";

/** { country, national, e164, valid } for a national number typed for `country`. */
export const describePhone = (country, national) => {
  const raw = (national || "").trim();
  const parsed = raw ? parsePhoneNumberFromString(raw, country) : undefined;
  return {
    country: parsed?.country || country,
    national: raw,
    e164: parsed?.number || "",
    valid: Boolean(parsed?.isValid()),
  };
};
