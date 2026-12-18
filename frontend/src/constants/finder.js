// ============================================================
// HOMLYO - Property Finder / Marketplace filter definitions
//
// Every filter here is a query parameter the backend understands
// (backend/properties/views.py _apply_discovery_filters), so the same
// object is used for the API call and for the page URL. Which filters a
// category shows is decided by FILTER_PROFILES below; sanitizeFilters()
// enforces it, so an irrelevant filter is never sent even if it arrives in
// a shared URL.
// ============================================================

import { SEARCH_CATEGORIES, RESIDENTIAL_TYPES, RENT_LEASE_LABEL, categoryLabel } from "./categories";

/**
 * Every property type the API accepts, grouped for the type selector.
 * Keys are the stored values and never change. Type and category names are
 * Title Case (every word, both sides of a "/"): COPY_STANDARD.md.
 * "plot" is shown as "Open Plot" (same stored value, no duplicate option).
 */
export const PROPERTY_TYPES = Object.freeze([
  { key: "apartment", label: "Apartment", group: "residential" },
  { key: "villa", label: "Villa", group: "residential" },
  { key: "house", label: "Independent House", group: "residential" },
  { key: "builder_floor", label: "Builder Floor", group: "residential" },
  { key: "office", label: "Office Space", group: "commercial" },
  { key: "shop", label: "Shop / Showroom", group: "commercial" },
  { key: "warehouse", label: "Warehouse / Godown", group: "commercial" },
  { key: "commercial", label: "Other Commercial", group: "commercial" },
  { key: "plot", label: "Open Plot", group: "land" },
  { key: "open_land", label: "Open Land", group: "land" },
  { key: "agricultural_land", label: "Agricultural Land", group: "land" },
]);

export const TYPE_GROUP_LABELS = Object.freeze({
  residential: "Residential",
  commercial: "Commercial",
  land: "Plots & Lands",
});

const typesIn = (...groups) => PROPERTY_TYPES.filter((t) => groups.includes(t.group)).map((t) => t.key);
const ALL_TYPES = PROPERTY_TYPES.map((t) => t.key);

export const propertyTypeLabel = (key) => PROPERTY_TYPES.find((t) => t.key === key)?.label || "";

/**
 * Purposes a search can ask for. Legacy "use" is not offered. "rent" means
 * Rent / Lease: the API is asked for both (see apiPurpose).
 */
export const PURPOSE_OPTIONS = Object.freeze([
  { key: "sale", label: "Buy" },
  { key: "rent", label: RENT_LEASE_LABEL },
]);

/** The ?purpose= value sent to the API for a finder purpose. */
export const apiPurpose = (purpose) => (purpose === "rent" ? "rent,lease" : purpose);

/** Tabs shown by the Property Finder and the dashboard Marketplace. */
export const LISTING_TABS = Object.freeze([
  { key: "", label: "All" },
  { key: "buy", label: "Buy" },
  { key: "rent", label: RENT_LEASE_LABEL },
  ...SEARCH_CATEGORIES.filter((c) => !["buy", "rent"].includes(c.key)).map((c) => ({
    key: c.key,
    label: c.label,
  })),
]);

/**
 * What each category shows.
 *  purpose : the Buy/Rent selector (hidden where the tab already is one)
 *  types   : property types offered in the type selector
 *  rooms   : bedrooms/bathrooms - "auto" = only while the chosen type is
 *            residential (or no type is chosen)
 *  areaLabel / projectLabel : label for the area range / project search
 *  budget  : "sale" (lakh/crore) or "rent" (per month); "purpose" = follow
 *            the chosen purpose
 */
export const FILTER_PROFILES = Object.freeze({
  "": { purpose: true, types: ALL_TYPES, rooms: "auto", areaLabel: "Area (sq.ft)", budget: "purpose" },
  buy: { purpose: false, types: ALL_TYPES, rooms: "auto", areaLabel: "Area (sq.ft)", budget: "sale" },
  rent: { purpose: false, types: ALL_TYPES, rooms: "auto", areaLabel: "Area (sq.ft)", budget: "rent" },
  lease: { purpose: false, types: ALL_TYPES, rooms: "auto", areaLabel: "Area (sq.ft)", budget: "rent" },
  commercial: {
    purpose: true, types: typesIn("commercial"), rooms: false,
    areaLabel: "Built-up area (sq.ft)", budget: "purpose",
  },
  plots: {
    purpose: true, types: typesIn("land"), rooms: false,
    areaLabel: "Land area (sq.ft)", budget: "purpose",
  },
  new_projects: {
    purpose: true, types: ALL_TYPES, rooms: "auto", areaLabel: "Area (sq.ft)",
    projectLabel: "Project name", budget: "purpose",
  },
  gated: {
    purpose: true, types: [...typesIn("residential"), "plot"], rooms: "auto",
    areaLabel: "Area (sq.ft)", projectLabel: "Community / project name", budget: "purpose",
  },
});

// HOMLYO-3 detail filters ("More filters"). Keys are API parameters.
const DETAILS_RESIDENTIAL = Object.freeze([
  "furnishing", "availability", "possession_by", "facing", "min_parking", "amenities", "negotiable", "listed_by",
]);
const DETAILS_COMMERCIAL = Object.freeze([
  "furnishing", "availability", "possession_by", "min_parking", "amenities", "negotiable", "listed_by",
]);
const DETAILS_LAND = Object.freeze(["facing", "amenities", "negotiable", "listed_by"]);
export const DETAIL_KEYS = DETAILS_RESIDENTIAL;

export const DETAIL_VALUES = Object.freeze({
  furnishing: ["unfurnished", "semi", "fully"],
  availability: ["ready", "under_construction"],
  facing: ["north", "north_east", "east", "south_east", "south", "south_west", "west", "north_west"],
  listed_by: ["owner", "agent"],
});
export const PARKING_OPTIONS = Object.freeze(["", "1", "2", "3"]);

const typeGroup = (type) => PROPERTY_TYPES.find((t) => t.key === type)?.group || "";

/** Amenity group for the current search: the chosen type, else the category. */
export const amenityGroupFor = (filters) =>
  typeGroup(filters.property_type)
  || (filters.category === "plots" ? "land" : filters.category === "commercial" ? "commercial" : "residential");

/** Which "More filters" apply: land and commercial types have fewer. */
export const detailKeysFor = (filters) => {
  const group = amenityGroupFor(filters);
  if (group === "land") return DETAILS_LAND;
  if (group === "commercial") return DETAILS_COMMERCIAL;
  return DETAILS_RESIDENTIAL;
};

export const profileFor = (category) => FILTER_PROFILES[category] || FILTER_PROFILES[""];

/** "sale" or "rent" budget presets for the current filters. */
export const budgetMode = (filters) => {
  const profile = profileFor(filters.category);
  if (profile.budget !== "purpose") return profile.budget;
  return filters.purpose === "rent" || filters.purpose === "lease" ? "rent" : "sale";
};

const L = 100000;
const CR = 10000000;
export const BUDGET_PRESETS = Object.freeze({
  sale: [10 * L, 25 * L, 50 * L, 75 * L, CR, 2 * CR, 5 * CR, 10 * CR, 25 * CR],
  rent: [5000, 10000, 20000, 30000, 50000, L, 2 * L, 5 * L, 10 * L],
});

/** Whether bedroom / bathroom filters apply to the current filters. */
export const showsRooms = (filters) => {
  const rooms = profileFor(filters.category).rooms;
  if (!rooms) return false;
  return !filters.property_type || RESIDENTIAL_TYPES.includes(filters.property_type);
};

export const BEDROOM_OPTIONS = Object.freeze([
  { key: "", label: "Any", min: "", max: "" },
  { key: "1", label: "1 BHK", min: "1", max: "1" },
  { key: "2", label: "2 BHK", min: "2", max: "2" },
  { key: "3", label: "3 BHK", min: "3", max: "3" },
  { key: "4", label: "4+ BHK", min: "4", max: "" },
]);
export const BATHROOM_OPTIONS = Object.freeze(["", "1", "2", "3"]);

export const SORT_OPTIONS = Object.freeze([
  { key: "", label: "Newest first" },
  { key: "oldest", label: "Oldest first" },
  { key: "price_asc", label: "Price: low to high" },
  { key: "price_desc", label: "Price: high to low" },
  { key: "area_desc", label: "Area: largest first" },
  { key: "area_asc", label: "Area: smallest first" },
]);

export const PAGE_SIZE = 12;

/** Every filter key, in URL order. `page` is kept with the filters. */
export const EMPTY_FILTERS = Object.freeze({
  category: "",
  q: "",
  purpose: "",
  property_type: "",
  min_bedrooms: "",
  max_bedrooms: "",
  min_bathrooms: "",
  min_price: "",
  max_price: "",
  min_area: "",
  max_area: "",
  project: "",
  state: "",
  city: "",
  locality: "",
  pincode: "",
  status: "",
  furnishing: "",
  availability: "",
  possession_by: "",
  facing: "",
  min_parking: "",
  amenities: "",
  negotiable: "",
  listed_by: "",
  ordering: "",
  page: "",
});

const VALID = {
  category: (v) => LISTING_TABS.some((t) => t.key && t.key === v),
  purpose: (v) => PURPOSE_OPTIONS.some((p) => p.key === v),
  property_type: (v) => ALL_TYPES.includes(v),
  ordering: (v) => SORT_OPTIONS.some((o) => o.key && o.key === v),
  status: (v) => v === "available",
  furnishing: (v) => DETAIL_VALUES.furnishing.includes(v),
  availability: (v) => DETAIL_VALUES.availability.includes(v),
  facing: (v) => DETAIL_VALUES.facing.includes(v),
  listed_by: (v) => DETAIL_VALUES.listed_by.includes(v),
  negotiable: (v) => v === "1",
  possession_by: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)),
  // Comma-separated amenity keys; the API drops unknown ones.
  amenities: (v) => /^[a-z_]{2,40}(,[a-z_]{2,40}){0,9}$/.test(v),
};
const NUMERIC = new Set([
  "min_bedrooms", "max_bedrooms", "min_bathrooms",
  "min_price", "max_price", "min_area", "max_area", "page", "min_parking",
]);
const TEXT_MAX = 100;

/** Filters from a query string (URL or stash). Unknown or bad values are dropped. */
export const parseFilters = (search) => {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search || "");
  const out = { ...EMPTY_FILTERS };
  for (const key of Object.keys(EMPTY_FILTERS)) {
    const raw = (params.get(key) || "").trim();
    if (!raw) continue;
    if (VALID[key]) {
      if (VALID[key](raw)) out[key] = raw;
    } else if (NUMERIC.has(key)) {
      if (/^\d{1,12}$/.test(raw)) out[key] = String(Number(raw));
    } else if (key === "pincode") {
      out[key] = raw.replace(/\D/g, "").slice(0, 6);
    } else {
      out[key] = raw.slice(0, TEXT_MAX);
    }
  }
  if (out.page === "1" || out.page === "0") out.page = "";
  return sanitizeFilters(out);
};

/**
 * Drop every filter the selected category does not show, so a category
 * switch (or a hand-edited URL) can never leave an invisible filter active.
 */
export const sanitizeFilters = (filters) => {
  const f = { ...EMPTY_FILTERS, ...filters };
  const profile = profileFor(f.category);
  if (!profile.purpose) f.purpose = "";
  if (f.property_type && !profile.types.includes(f.property_type)) f.property_type = "";
  if (!showsRooms(f)) {
    f.min_bedrooms = "";
    f.max_bedrooms = "";
    f.min_bathrooms = "";
  }
  if (!profile.projectLabel) f.project = "";
  const details = detailKeysFor(f);
  for (const key of DETAIL_KEYS) {
    if (!details.includes(key)) f[key] = "";
  }
  if (f.availability === "ready") f.possession_by = "";
  return f;
};

/** Query string for the API and the page URL (empty values omitted). */
export const filtersToQuery = (filters, extra = {}) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, ...extra })) {
    const v = typeof value === "string" ? value.trim() : value;
    if (v !== "" && v !== null && v !== undefined) params.set(key, String(v));
  }
  return params.toString();
};

/** Client-side checks shown next to the fields; the API ignores bad ranges. */
export const filterErrors = (filters) => {
  const errors = {};
  const num = (k) => (filters[k] === "" ? null : Number(filters[k]));
  const pairs = [
    ["min_price", "max_price", "price", "Maximum budget must be more than the minimum."],
    ["min_area", "max_area", "area", "Maximum area must be more than the minimum."],
  ];
  for (const [lo, hi, key, msg] of pairs) {
    const a = num(lo);
    const b = num(hi);
    if (a !== null && b !== null && b < a) errors[key] = msg;
  }
  if (filters.pincode && !/^\d{3,6}$/.test(filters.pincode)) {
    errors.pincode = "Enter a 6-digit PIN code, or its first 3 digits for a region.";
  }
  return errors;
};

/** Filters that are safe to send: a range with an error is left out. */
export const appliedFilters = (filters) => {
  const f = sanitizeFilters(filters);
  const errors = filterErrors(f);
  if (errors.price) {
    f.min_price = "";
    f.max_price = "";
  }
  if (errors.area) {
    f.min_area = "";
    f.max_area = "";
  }
  if (errors.pincode) f.pincode = "";
  return f;
};

/** Applied filters in the form the API takes (Rent / Lease asks for both). */
export const apiFilters = (filters) => {
  const f = appliedFilters(filters);
  return f.purpose ? { ...f, purpose: apiPurpose(f.purpose) } : f;
};

/** Number of active filters other than category, search, sort and page. */
export const activeFilterCount = (filters) =>
  Object.entries(filters).filter(
    ([k, v]) => v && !["category", "q", "ordering", "page", "max_bedrooms"].includes(k)
  ).length;

export const tabLabel = (key) => (key ? categoryLabel(key) : "All properties");
