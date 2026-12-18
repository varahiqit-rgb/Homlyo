// Enforces COPY_STANDARD.md: sentence case for labels, badges and titles,
// and no regressions to known Title Case strings - except property type and
// listing category names, which are Title Case (§1, "Category names").
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

import { PROPERTY_TYPES, TYPE_GROUP_LABELS } from "./constants/finder";
import { PURPOSE_LABELS, SEARCH_CATEGORIES } from "./constants/categories";
import { LISTING_CATEGORIES } from "./constants/listingForm";
import { LISTING_BADGES } from "./constants/serviceNames";
import { VERIFICATION_STATES, VERIFICATION_DOCS, DOC_STATUS } from "./utils/verificationStatus";
import { titleForPage } from "./utils/pageMeta";

// Words that keep their capitals mid-sentence (see COPY_STANDARD.md §1).
const PROPER = [
  "HOMLYO", "Property Marketplace", "Property Verification", "Property Protection",
  "Property Finder", "Marketplace", "Aadhaar", "India", "Indian", "Basic", "Standard", "Premium",
  "HOMLYO Support",
];
const ACRONYM = /^[A-Z0-9.&]{2,}$/;

function titleCaseWords(label) {
  let s = String(label);
  for (const p of PROPER) s = s.split(p).join("");
  return s
    .split(/[\s/·,:()–-]+/)
    .slice(1)
    .filter((w) => /^[A-Z][a-z]/.test(w) && !ACRONYM.test(w));
}

const expectSentenceCase = (label) =>
  expect(titleCaseWords(label), `"${label}" should be sentence case`).toEqual([]);

describe("Copy standard: sentence case", () => {
  it("status, badge and category labels", () => {
    [
      ...Object.values(PURPOSE_LABELS),
      ...Object.values(LISTING_BADGES),
      ...Object.values(VERIFICATION_STATES).map((s) => s.label),
      ...VERIFICATION_DOCS.map((d) => d.label),
      ...Object.values(DOC_STATUS).map((d) => d.label),
    ].forEach(expectSentenceCase);
  });

  it("property type and category names are Title Case, on both sides of a slash", () => {
    const names = [
      ...PROPERTY_TYPES.map((t) => t.label),
      ...Object.values(TYPE_GROUP_LABELS),
      ...SEARCH_CATEGORIES.map((c) => c.label),
      ...LISTING_CATEGORIES.map((c) => c.label),
    ];
    expect(names).toEqual(expect.arrayContaining([
      "Office Space", "Shop / Showroom", "Open Plot", "Open Land", "Warehouse / Godown",
      "Plots & Lands", "Rent / Lease", "New Projects", "Gated Communities",
    ]));
    for (const name of names) {
      const lower = name.split(/[\s/]+/).filter((w) => w && w !== "&" && !/^[A-Z0-9]/.test(w));
      expect(lower, `"${name}" should be Title Case`).toEqual([]);
    }
  });

  it("page titles", () => {
    for (const page of [
      "home", "login", "register", "dashboard", "my-properties", "add-property", "saved",
      "verification", "support", "not-found", "forgot-password", "messages", "settings",
    ]) {
      expectSentenceCase(titleForPage(page).replace(/ · HOMLYO$/, "").replace(/^HOMLYO - /, ""));
    }
  });

  it("status badges (StatusBadge MAP)", () => {
    const src = fs.readFileSync(path.join(__dirname, "components/ui/StatusBadge.jsx"), "utf8");
    const labels = [...src.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
    expect(labels.length).toBeGreaterThan(15);
    labels.forEach(expectSentenceCase);
  });
});

describe("Copy standard: no Title Case regressions in the source", () => {
  // Strings fixed in the copy pass. They must not come back as UI text.
  const BANNED = [
    "Add Property", "Add property<", "Saved Properties\"", "My Properties\"", "Sign In Required",
    "Legally Verified\"", "Verification Pending\"", "Protection Active\"", "Under Review by Legal Team",
    "Verification Declined",
    "\"For Sale\"", "\"For Rent\"", "Request a Security Assessment", "Explore Protection Plans",
    "Search Properties<", "View Details <", "HOMLYO Live Chat", "Privacy Reminder<",
    "I Understand, Continue", "Complete Verification<",
  ];
  const files = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(jsx|js)$/.test(e.name) && !/\.test\./.test(e.name)) files.push(p);
    }
  })(__dirname);

  it.each(BANNED)("%s", (needle) => {
    const hits = files.filter((f) =>
      fs.readFileSync(f, "utf8").split("\n").some((line) =>
        line.includes(needle) && !/^\s*(\/\/|\*|\/\*)/.test(line)));
    expect(hits.map((f) => path.relative(__dirname, f))).toEqual([]);
  });
});

describe("Copy standard: backend choice labels go through displayLabel()", () => {
  // Django `choices` labels are Title Case ("Inspection Scheduled"); they
  // are sentence-cased in the presentation layer, never in the database.
  const FIELD = /(status|property_type|doc_type|interest|topic|kind|reason|verification|furnishing|facing|availability|purpose|eligibility)_display\b/;
  it("no raw *_display label is rendered", () => {
    const offenders = [];
    (function walk(dir) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(jsx|js)$/.test(e.name) && !/\.test\./.test(e.name) && !/displayLabel\.js$/.test(e.name)) {
          fs.readFileSync(p, "utf8").split("\n").forEach((line, i) => {
            if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
            const m = line.match(new RegExp(`[\\w$\\]?]+\\??\\.${FIELD.source}`, "g")) || [];
            m.forEach((hit) => {
              const at = line.indexOf(hit);
              // Wrapped when the expression right before the hit is
              // `displayLabel(` + an identifier chain (row.assessment.).
              const before = line.slice(0, at);
              if (!/displayLabel\(\s*[\w$?.[\]]*$/.test(before)) {
                offenders.push(`${path.relative(__dirname, p)}:${i + 1}: ${hit}`);
              }
            });
          });
        }
      }
    })(__dirname);
    expect(offenders).toEqual([]);
  });
});
