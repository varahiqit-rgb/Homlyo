// ============================================================
// WhatsApp click-to-chat helpers (wa.me links) and the admin "leftover step"
// follow-up templates.
//
// Nothing here sends a message. A wa.me link opens WhatsApp (WhatsApp Web on
// a computer, using whichever account is signed in in that browser) with the
// recipient and a draft message filled in; a person reviews the draft and
// presses Send. Sending in the background would need the Meta WhatsApp Cloud
// API, which this app does not use for follow-ups.
//
// Leftover-step detection reads only real server state:
//   User      email_verified, is_verified, property_count | stats.properties
//             | recent_properties (admin user detail / list)
//   Property  verification_status: not_requested | pending | in_review |
//             approved | rejected (+ "needs_info" via verificationState())
//   Document  doc_type, status: uploaded | received | in_review | verified |
//             needs_correction; required types come from REQUIRED_DOCS.
// ============================================================

import { parsePhoneNumberFromString } from "libphonenumber-js/min";

import { formatPhone } from "./telLink";
import { REQUIRED_DOCS, verificationState } from "./verificationStatus";
import { HOMLYO_WHATSAPP, waMeUrl } from "./whatsappLink";

export { HOMLYO_WHATSAPP, SUPPORT_WHATSAPP_MESSAGE, supportWhatsAppUrl, waMeUrl } from "./whatsappLink";

/** The six follow-up templates, in priority order. */
export const WHATSAPP_FOLLOWUP_TEMPLATES = Object.freeze({
  otp_pending: {
    key: "otp_pending",
    label: "E-mail verification pending",
    description: "The account's e-mail OTP has not been confirmed yet.",
  },
  no_property: {
    key: "no_property",
    label: "No property listed",
    description: "The account has not listed any property.",
  },
  docs_missing: {
    key: "docs_missing",
    label: "Verification documents missing",
    description: "A required verification document has not been uploaded.",
  },
  correction_needed: {
    key: "correction_needed",
    label: "Correction needed",
    description: "Verification was rejected or the legal team asked for more information.",
  },
  verification_pending: {
    key: "verification_pending",
    label: "Verification in progress",
    description: "The verification request is submitted or under legal review.",
  },
  agent_followup: {
    key: "agent_followup",
    label: "General agent follow-up",
    description: "No pending step was found. A general follow-up from a HOMLYO agent.",
  },
});

export const FOLLOWUP_TEMPLATE_KEYS = Object.freeze(Object.keys(WHATSAPP_FOLLOWUP_TEMPLATES));

/** Number of listings on an admin user record, or null when unknown. */
function listingCount(user) {
  if (!user) return null;
  const candidates = [user.property_count, user.stats?.properties];
  for (const value of candidates) {
    if (value !== undefined && value !== null && value !== "" && !Number.isNaN(Number(value))) {
      return Number(value);
    }
  }
  if (Array.isArray(user.recent_properties)) return user.recent_properties.length;
  return null;
}

function emailOtpPending(user) {
  if (!user) return false;
  if (typeof user.email_verified === "boolean") return !user.email_verified;
  // Older payloads without the per-channel flag: fall back to the account flag.
  return user.is_verified === false;
}

/**
 * The template key for the customer's next unfinished step.
 * Priority: otp_pending > no_property > correction_needed > docs_missing >
 * verification_pending > agent_followup.
 * `documents` defaults to property.documents; when neither is known, the
 * missing-documents check is skipped (never assumed).
 */
export function detectLeftoverStep({ user, property, documents } = {}) {
  if (emailOtpPending(user)) return "otp_pending";

  if (!property) {
    return listingCount(user) === 0 ? "no_property" : "agent_followup";
  }

  const docs = Array.isArray(documents)
    ? documents
    : Array.isArray(property.documents)
      ? property.documents
      : null;
  const state = verificationState(property, docs || undefined);

  if (state === "needs_info" || state === "rejected") return "correction_needed";
  if (docs && docs.some((d) => d?.status === "needs_correction")) return "correction_needed";

  if (docs && state !== "approved") {
    const missing = REQUIRED_DOCS.some((req) => !docs.some((d) => d?.doc_type === req.key));
    if (missing) return "docs_missing";
  }

  if (state === "pending" || state === "in_review") return "verification_pending";
  return "agent_followup";
}

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

function propertyPhrase(title, city) {
  if (title && city) return `your property "${title}" in ${city}`;
  if (title) return `your property "${title}"`;
  if (city) return `your property in ${city}`;
  return "your property";
}

const AGENT_LINE =
  "One of our HOMLYO agents will reach out to you shortly to help you with this. You can also reply here with any questions.";

/**
 * Editable follow-up text for a template. Unknown keys fall back to the
 * general agent follow-up. Every field is optional.
 */
export function buildFollowupMessage(key, { name, propertyTitle, city, reason } = {}) {
  const who = clean(name);
  const title = clean(propertyTitle);
  const place = clean(city);
  const note = clean(reason);
  const property = propertyPhrase(title, place);
  const greeting = who ? `Hello ${who},` : "Hello,";

  let body;
  switch (key) {
    case "otp_pending":
      body = [
        "Thank you for registering with HOMLYO. Your account is almost ready: the e-mail verification step is still pending.",
        "Please sign in and enter the one-time code we sent to your e-mail address to finish verifying your account. For your security, HOMLYO will never ask you to share that code with anyone.",
      ];
      break;
    case "no_property":
      body = [
        "Thank you for joining HOMLYO. We noticed you haven't listed a property yet.",
        "Listing takes only a few minutes from your dashboard: add the location, price and photos, and your listing goes live in the Property Marketplace.",
      ];
      break;
    case "docs_missing":
      body = [
        `Thank you for listing ${property} with HOMLYO.`,
        "To complete its legal verification, we still need the required documents: proof of ownership and a property address proof. Please upload them from the Verification section of your dashboard.",
      ];
      break;
    case "correction_needed":
      body = [
        `Our legal team has reviewed the verification documents for ${property} and needs a correction or some additional information before the verification can be completed.`,
        ...(note ? [`Reviewer's note: ${note}`] : []),
        "Please upload the corrected documents from the Verification section of your dashboard and resubmit them for review.",
      ];
      break;
    case "verification_pending":
      body = [
        `Thank you for requesting verification of ${property}. Your documents are with HOMLYO's legal team and the review is in progress.`,
        "There is nothing you need to do right now. We will let you know as soon as the review is complete or if anything else is needed.",
      ];
      break;
    default:
      body = [
        title || place
          ? `Thank you for choosing HOMLYO for ${property}. We'd like to follow up and help you with your next steps.`
          : "Thank you for choosing HOMLYO. We'd like to follow up and help you with your next steps on buying, selling, renting, verification or protection.",
      ];
  }

  return [greeting, ...body, AGENT_LINE, `Regards,\nTeam HOMLYO\n${HOMLYO_WHATSAPP.display}`].join("\n\n");
}

/**
 * Digits-only international number for wa.me ("919876543210"), or "" when
 * the value is not a valid number. A number without "+" is only accepted
 * with a `defaultCountry` (ISO code such as "IN"); no country code is ever
 * guessed. Masked values ("+91******3210") are rejected.
 */
export function normalizeWhatsAppNumber(raw, defaultCountry) {
  const text = String(raw ?? "").trim();
  if (!text || /[*xX]/.test(text)) return "";
  const international = text.startsWith("+") || text.startsWith("00");
  const value = text.startsWith("00") ? `+${text.slice(2)}` : text;
  const country = !international && defaultCountry ? String(defaultCountry).toUpperCase() : undefined;
  if (!international && !country) return "";
  let parsed;
  try {
    parsed = parsePhoneNumberFromString(value, country);
  } catch {
    return "";
  }
  if (!parsed || !parsed.isValid()) return "";
  return parsed.number.replace(/\D/g, "");
}

/** "+91 98765 43210" for a normalised number, "" when invalid. */
export const formatWhatsAppNumber = (raw, defaultCountry) => {
  const digits = normalizeWhatsAppNumber(raw, defaultCountry);
  return digits ? formatPhone(`+${digits}`) : "";
};

/**
 * https://wa.me/<number>?text=<encoded message>, or "" when the number is
 * not valid (see normalizeWhatsAppNumber). The message is URL-encoded; an
 * empty message adds no text.
 */
export function buildWhatsAppUrl(phone, message = "", defaultCountry) {
  const digits = normalizeWhatsAppNumber(phone, defaultCountry);
  return digits ? waMeUrl(digits, message) : "";
}
