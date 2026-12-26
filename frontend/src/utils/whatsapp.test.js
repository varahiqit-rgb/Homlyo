import { describe, expect, it } from "vitest";

import { HOMLYO_PHONE, HOMLYO_WHATSAPP } from "../constants/contact";
import {
  FOLLOWUP_TEMPLATE_KEYS,
  SUPPORT_WHATSAPP_MESSAGE,
  WHATSAPP_FOLLOWUP_TEMPLATES,
  buildFollowupMessage,
  buildWhatsAppUrl,
  detectLeftoverStep,
  formatWhatsAppNumber,
  normalizeWhatsAppNumber,
  supportWhatsAppUrl,
  waMeUrl,
} from "./whatsapp";

const KEYS = [
  "otp_pending", "no_property", "docs_missing",
  "correction_needed", "verification_pending", "agent_followup",
];

const verifiedUser = { id: 1, name: "Asha", email_verified: true, is_verified: true, property_count: 2 };
const requiredDocs = [
  { id: 1, doc_type: "ownership", status: "uploaded" },
  { id: 2, doc_type: "address_proof", status: "received" },
];
const prop = (extra = {}) => ({ id: 9, title: "Lake View Villa", city: "Hyderabad", ...extra });

describe("WhatsApp business number", () => {
  it("is the configured HOMLYO WhatsApp number", () => {
    expect(HOMLYO_WHATSAPP.number).toBe("918328143084");
    expect(HOMLYO_WHATSAPP.display).toBe("+91 83281 43084");
    expect(HOMLYO_WHATSAPP.number).toBe(HOMLYO_PHONE.tel.replace("+", ""));
  });

  it("public support link points to 918328143084 with an encoded draft", () => {
    const url = supportWhatsAppUrl();
    expect(url.startsWith("https://wa.me/918328143084?text=")).toBe(true);
    expect(decodeURIComponent(url.split("?text=")[1])).toBe(SUPPORT_WHATSAPP_MESSAGE);
  });
});

describe("Follow-up templates", () => {
  it("defines exactly the six template keys, in priority order", () => {
    expect(FOLLOWUP_TEMPLATE_KEYS).toEqual(KEYS);
    for (const key of KEYS) {
      expect(WHATSAPP_FOLLOWUP_TEMPLATES[key].key).toBe(key);
      expect(WHATSAPP_FOLLOWUP_TEMPLATES[key].label).toBeTruthy();
      expect(WHATSAPP_FOLLOWUP_TEMPLATES[key].description).toBeTruthy();
    }
  });

  it.each(KEYS)("%s builds a complete message that says an agent will reach out", (key) => {
    const text = buildFollowupMessage(key, { name: "Asha", propertyTitle: "Lake View Villa", city: "Hyderabad" });
    expect(text.startsWith("Hello Asha,")).toBe(true);
    expect(text).toMatch(/HOMLYO agents will reach out to you/);
    expect(text).toContain("Team HOMLYO");
    expect(text).toContain("+91 83281 43084");
    expect(text).not.toMatch(/undefined|null/);
  });

  it("each template has its own wording", () => {
    const texts = KEYS.map((k) => buildFollowupMessage(k, {}));
    expect(new Set(texts).size).toBe(KEYS.length);
    expect(texts[0]).toMatch(/e-mail verification step is still pending/);
    expect(texts[0]).toMatch(/never ask you to share that code/);
    expect(texts[1]).toMatch(/haven't listed a property yet/);
    expect(texts[2]).toMatch(/proof of ownership and a property address proof/);
    expect(texts[3]).toMatch(/correction or some additional information/);
    expect(texts[4]).toMatch(/review is in progress/);
  });

  it("personalises with name, property title and city", () => {
    const text = buildFollowupMessage("docs_missing", { name: "  Ravi  Kumar ", propertyTitle: "Lake View Villa", city: "Hyderabad" });
    expect(text.startsWith("Hello Ravi Kumar,")).toBe(true);
    expect(text).toContain('your property "Lake View Villa" in Hyderabad');
    expect(buildFollowupMessage("docs_missing", { propertyTitle: "Lake View Villa" })).toContain('your property "Lake View Villa" with HOMLYO');
    expect(buildFollowupMessage("docs_missing", { city: "Pune" })).toContain("your property in Pune with HOMLYO");
  });

  it("handles missing optional fields safely", () => {
    for (const key of KEYS) {
      const text = buildFollowupMessage(key);
      expect(text.startsWith("Hello,")).toBe(true);
      expect(text).not.toMatch(/undefined|null|""/);
    }
    expect(buildFollowupMessage("docs_missing", { name: null, propertyTitle: undefined, city: "" })).toContain("listing your property with HOMLYO");
  });

  it("includes the reviewer's reason only on the correction template", () => {
    const reason = "The sale deed page 2 is unreadable.";
    expect(buildFollowupMessage("correction_needed", { reason })).toContain(`Reviewer's note: ${reason}`);
    expect(buildFollowupMessage("correction_needed", {})).not.toContain("Reviewer's note");
    expect(buildFollowupMessage("verification_pending", { reason })).not.toContain(reason);
  });

  it("unknown keys fall back to the general follow-up", () => {
    expect(buildFollowupMessage("nope", { name: "A" })).toBe(buildFollowupMessage("agent_followup", { name: "A" }));
  });
});

describe("detectLeftoverStep", () => {
  it("OTP pending: the e-mail OTP is not confirmed", () => {
    expect(detectLeftoverStep({ user: { ...verifiedUser, email_verified: false } })).toBe("otp_pending");
    // Payload without the per-channel flag falls back to is_verified.
    expect(detectLeftoverStep({ user: { is_verified: false, property_count: 1 } })).toBe("otp_pending");
  });

  it("no property: the account has zero listings", () => {
    expect(detectLeftoverStep({ user: { ...verifiedUser, property_count: 0 } })).toBe("no_property");
    expect(detectLeftoverStep({ user: { ...verifiedUser, property_count: undefined, stats: { properties: 0 } } })).toBe("no_property");
    expect(detectLeftoverStep({ user: { email_verified: true, recent_properties: [] } })).toBe("no_property");
  });

  it("does not assume zero listings when the count is unknown", () => {
    expect(detectLeftoverStep({ user: { email_verified: true } })).toBe("agent_followup");
  });

  it("missing documents: a required document type is not uploaded", () => {
    const docs = [{ id: 1, doc_type: "ownership", status: "uploaded" }];
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "not_requested" }), documents: docs })).toBe("docs_missing");
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "pending" }), documents: [] })).toBe("docs_missing");
    // documents default to property.documents
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "not_requested", documents: [] }) })).toBe("docs_missing");
  });

  it("never reports missing documents when documents are not known", () => {
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "not_requested" }) })).toBe("agent_followup");
  });

  it("correction needed: rejected, or more information requested", () => {
    expect(detectLeftoverStep({ property: prop({ verification_status: "rejected" }), documents: requiredDocs })).toBe("correction_needed");
    expect(detectLeftoverStep({ property: prop({ verification_status: "rejected", verification_needs_info: true }) })).toBe("correction_needed");
    const flagged = [requiredDocs[0], { ...requiredDocs[1], status: "needs_correction" }];
    expect(detectLeftoverStep({ property: prop({ verification_status: "in_review" }), documents: flagged })).toBe("correction_needed");
  });

  it("verification pending: submitted or under review", () => {
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "pending" }), documents: requiredDocs })).toBe("verification_pending");
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "in_review" }), documents: requiredDocs })).toBe("verification_pending");
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "in_review" }) })).toBe("verification_pending");
  });

  it("general agent follow-up when nothing is pending", () => {
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "approved" }), documents: [] })).toBe("agent_followup");
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "not_requested" }), documents: requiredDocs })).toBe("agent_followup");
    expect(detectLeftoverStep({ user: verifiedUser })).toBe("agent_followup");
    expect(detectLeftoverStep()).toBe("agent_followup");
    expect(detectLeftoverStep({})).toBe("agent_followup");
  });

  it("priority when several conditions hold", () => {
    const unverified = { ...verifiedUser, email_verified: false, property_count: 0 };
    // OTP beats everything.
    expect(detectLeftoverStep({ user: unverified })).toBe("otp_pending");
    expect(detectLeftoverStep({ user: unverified, property: prop({ verification_status: "rejected" }), documents: [] })).toBe("otp_pending");
    // A correction request beats missing documents.
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "rejected" }), documents: [] })).toBe("correction_needed");
    // Missing documents beat "pending".
    expect(detectLeftoverStep({ user: verifiedUser, property: prop({ verification_status: "pending" }), documents: [requiredDocs[0]] })).toBe("docs_missing");
    // A known property means the account is not "no property", even if the count is stale.
    expect(detectLeftoverStep({ user: { ...verifiedUser, property_count: 0 }, property: prop({ verification_status: "in_review" }) })).toBe("verification_pending");
  });
});

describe("Phone numbers for WhatsApp", () => {
  it("accepts valid international numbers and returns wa.me digits", () => {
    expect(normalizeWhatsAppNumber("+919876543210")).toBe("919876543210");
    expect(normalizeWhatsAppNumber("+91 98765-43210")).toBe("919876543210");
    expect(normalizeWhatsAppNumber("+44 7911 123456")).toBe("447911123456");
    expect(normalizeWhatsAppNumber("0044 7911 123456")).toBe("447911123456");
    expect(normalizeWhatsAppNumber("+12025550123")).toBe("12025550123");
  });

  it("uses the account's country only when the number has no country code", () => {
    expect(normalizeWhatsAppNumber("9876543210", "IN")).toBe("919876543210");
    expect(normalizeWhatsAppNumber("9876543210", "in")).toBe("919876543210");
    // No country code and no country: never guessed.
    expect(normalizeWhatsAppNumber("9876543210")).toBe("");
  });

  it("rejects masked, invalid and empty values", () => {
    for (const bad of ["+91******3210", "+91XXXXXX3210", "", null, undefined, "abc", "+123", "+17770000001", "+91 12345"]) {
      expect(normalizeWhatsAppNumber(bad)).toBe("");
    }
  });

  it("formats numbers for display", () => {
    expect(formatWhatsAppNumber("+919876543210")).toBe("+91 98765 43210");
    expect(formatWhatsAppNumber("+447911123456")).toBe("+447911123456");
    expect(formatWhatsAppNumber("+91******3210")).toBe("");
  });
});

describe("WhatsApp links", () => {
  it("builds https://wa.me/<number>?text=<encoded message>", () => {
    expect(buildWhatsAppUrl("+919876543210", "Hello")).toBe("https://wa.me/919876543210?text=Hello");
  });

  it("URL-encodes every special character, including newlines and emoji", () => {
    const message = 'Hi Asha & co,\n\n"Villa" #12 ? 50% off / now 🏠';
    const url = buildWhatsAppUrl("+919876543210", message);
    const query = url.split("?text=")[1];
    expect(query).not.toMatch(/[\s&#?"]/);
    expect(query).toContain("%0A%0A");
    expect(decodeURIComponent(query)).toBe(message);
    expect(new URL(url).searchParams.get("text")).toBe(message);
  });

  it("adds no text parameter for an empty message", () => {
    expect(buildWhatsAppUrl("+919876543210", "")).toBe("https://wa.me/919876543210");
    expect(buildWhatsAppUrl("+919876543210", "   ")).toBe("https://wa.me/919876543210");
  });

  it("returns no link at all for an invalid number", () => {
    expect(buildWhatsAppUrl("+91******3210", "Hi")).toBe("");
    expect(buildWhatsAppUrl("", "Hi")).toBe("");
    expect(buildWhatsAppUrl("javascript:alert(1)", "Hi")).toBe("");
  });

  it("always targets the wa.me host over https", () => {
    const url = new URL(buildWhatsAppUrl("+447911123456", "x"));
    expect(url.protocol).toBe("https:");
    expect(url.host).toBe("wa.me");
    expect(url.pathname).toBe("/447911123456");
  });
});

describe("Lightweight public link helper (waMeUrl)", () => {
  it("builds links for numbers already in international form", () => {
    expect(waMeUrl("+918328143084", "Hi there")).toBe("https://wa.me/918328143084?text=Hi%20there");
    expect(waMeUrl("918328143084")).toBe("https://wa.me/918328143084");
  });

  it("rejects masked, too short, too long, local-trunk and non-numeric values", () => {
    for (const bad of ["+91******3210", "1234567", "1234567890123456", "09876543210", "wa.me/91", "javascript:1", "", null]) {
      expect(waMeUrl(bad, "x")).toBe("");
    }
  });
});
