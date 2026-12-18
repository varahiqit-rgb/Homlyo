// ============================================================
// HOMLYO - marketplace categories (homepage, navigation, Property Finder)
//
// Keys mirror backend/properties/categories.py, which does the filtering
// server-side (?category=<key>). A listing can be in several categories,
// e.g. a gated-community villa for sale is in "buy" and "gated".
// ============================================================

import { Building2, Handshake, Home, KeyRound, LandPlot, Layers, ShieldCheck } from "lucide-react";

/**
 * The one label for the rent category (rent and lease listings together).
 * Sentence case per COPY_STANDARD.md; change it here to change it everywhere.
 */
export const RENT_LEASE_LABEL = "Rent / Lease";

/**
 * The homepage category tiles, in display order. The six search categories
 * come first; "Sell" is last and opens the listing wizard instead of a
 * search. Rent and lease listings share the "Rent / Lease" tile.
 */
export const HOME_CATEGORIES = Object.freeze([
  {
    key: "buy",
    label: "Buy",
    Icon: Home,
    description: "Apartments, villas and independent houses offered for sale.",
  },
  {
    key: "rent",
    label: RENT_LEASE_LABEL,
    Icon: KeyRound,
    description: "Homes and spaces available on rent or lease.",
  },
  {
    key: "commercial",
    label: "Commercial",
    Icon: Building2,
    description: "Offices, shops, showrooms and warehouses.",
  },
  {
    key: "plots",
    label: "Plots & Lands",
    Icon: LandPlot,
    description: "Open plots, open land and agricultural land.",
  },
  {
    key: "new_projects",
    label: "New Projects",
    Icon: Layers,
    description: "Listings in newly launched or under-construction projects.",
  },
  {
    key: "gated",
    label: "Gated Communities",
    Icon: ShieldCheck,
    description: "Properties inside gated, managed communities.",
  },
  {
    key: "sell",
    label: "Sell",
    Icon: Handshake,
    description: "List your property free and get enquiries without sharing your number.",
    to: "add-property",
  },
]);

/** Search categories (tiles that open a search, not an action). */
export const SEARCH_CATEGORIES = Object.freeze(HOME_CATEGORIES.filter((c) => !c.to));

/**
 * Every category key the API accepts (backend properties/categories.py).
 * "lease" is still accepted so old links keep working.
 */
export const CATEGORY_KEYS = Object.freeze([...SEARCH_CATEGORIES.map((c) => c.key), "lease"]);

const LABELS = { ...Object.fromEntries(SEARCH_CATEGORIES.map((c) => [c.key, c.label])), lease: "Lease" };

export const categoryLabel = (key) => LABELS[key] || "";
export const isCategoryKey = (key) => CATEGORY_KEYS.includes(key);

/**
 * Listing purpose as shown on cards. "use" is the legacy personal-use value
 * (no longer offered for new listings); it is shown neutrally.
 */
export const PURPOSE_LABELS = Object.freeze({
  sale: "For sale",
  rent: "For rent",
  lease: "For lease",
  use: "Personal use",
});

/** Property types whose bedroom / bathroom counts are meaningful. */
export const RESIDENTIAL_TYPES = Object.freeze(["apartment", "villa", "house", "builder_floor"]);
