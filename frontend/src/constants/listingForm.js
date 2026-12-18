// ============================================================
// HOMLYO - Add / Edit Property rules (Phase 4)
//
// One place decides, per category and property type, which fields the
// wizard shows, how they're labelled and what is required. The backend
// (properties/serializers.py) re-checks everything; these rules only make
// the form helpful. Only essential fields are required; the rest are
// clearly marked optional.
// ============================================================

import { Building2, Home, KeyRound, LandPlot, Layers, ShieldCheck } from "lucide-react";

import { PINCODE_RE } from "./india";
import { PROPERTY_TYPES } from "./finder";
import { RENT_LEASE_LABEL, categoryLabel } from "./categories";
import { AREA_UNITS as ALL_AREA_UNITS } from "../site/tools/calc";

// Units a lister may type an area in. HOMLYO always stores and shows areas
// in sq.ft (price per sq.ft, search filters), so the value is converted
// before it is sent; the review step shows both.
const LISTING_UNIT_KEYS = ["sqft", "sqyd", "sqm", "acre", "hectare", "cent", "guntha", "ground"];
export const LISTING_AREA_UNITS = Object.freeze(
  LISTING_UNIT_KEYS.map((k) => ALL_AREA_UNITS.find((u) => u.key === k)).filter(Boolean),
);
export const areaUnit = (key) => LISTING_AREA_UNITS.find((u) => u.key === key) || LISTING_AREA_UNITS[0];
export const AREA_UNIT_SHORT = Object.freeze({
  sqft: "sq.ft", sqyd: "sq.yd", sqm: "sq.m", acre: "acres", hectare: "hectares", cent: "cents",
  guntha: "guntha", ground: "grounds",
});

/** An area typed in `unitKey`, in sq.ft rounded to 2 decimals ("" stays ""). */
export function toSqft(value, unitKey = "sqft") {
  if (value === "" || value === null || value === undefined) return value;
  if (!unitKey) unitKey = "sqft";
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  if (unitKey === "sqft") return value;
  return String(Math.round(n * areaUnit(unitKey).sqft * 100) / 100);
}

export const LISTING_CATEGORIES = Object.freeze([
  {
    key: "buy", label: "Sell", Icon: Home,
    blurb: "Sell a home (apartment, villa, house or builder floor), an open plot or open land.",
    purposes: ["sale"], groups: ["residential"], extraTypes: ["plot", "open_land"],
  },
  {
    key: "rent", label: RENT_LEASE_LABEL, Icon: KeyRound,
    blurb: "Let a home, an open plot or open land on monthly rent or a longer lease.",
    purposes: ["rent", "lease"], groups: ["residential"], extraTypes: ["plot", "open_land"],
  },
  {
    key: "commercial", label: "Commercial", Icon: Building2,
    blurb: "Offices, shops, showrooms and warehouses.",
    purposes: ["sale", "rent", "lease"], groups: ["commercial"],
  },
  {
    key: "plots", label: categoryLabel("plots"), Icon: LandPlot,
    blurb: "Open plots, open land and agricultural land.",
    purposes: ["sale"], groups: ["land"],
  },
  {
    key: "new_projects", label: categoryLabel("new_projects"), Icon: Layers,
    blurb: "Units in a newly launched or under-construction project.",
    purposes: ["sale"], groups: ["residential", "commercial"],
    flags: { is_new_project: true }, needsProject: true,
  },
  {
    key: "gated", label: categoryLabel("gated"), Icon: ShieldCheck,
    blurb: "Homes and plots inside a gated, managed community.",
    purposes: ["sale", "rent"], groups: ["residential", "land"],
    flags: { in_gated_community: true }, needsProject: true,
  },
]);

export const listingCategory = (key) =>
  LISTING_CATEGORIES.find((c) => c.key === key) || LISTING_CATEGORIES[0];

export const PURPOSE_NAMES = Object.freeze({ sale: "Sell", rent: "Rent out", lease: "Lease out" });

/** Types offered for a category: its whole groups plus any single extra types (in PROPERTY_TYPES order). */
export const typesFor = (categoryKey) => {
  const { groups, extraTypes = [] } = listingCategory(categoryKey);
  return PROPERTY_TYPES.filter((t) => groups.includes(t.group) || extraTypes.includes(t.key));
};

export const groupOf = (type) => PROPERTY_TYPES.find((t) => t.key === type)?.group || "residential";

/**
 * Purposes offered for a category: sell, rent out or lease out. Legacy
 * "use" listings (and a lease listing in a category without lease) keep
 * their purpose while being edited.
 */
export const purposesFor = (form) => {
  const base = listingCategory(form.category).purposes;
  const extra = [];
  if (form.legacyLease && !base.includes("lease")) extra.push("lease");
  if (form.legacyUse) extra.push("use");
  return [...base, ...extra];
};

/** Best category for an existing listing (edit mode). */
export function categoryOfListing(p) {
  if (p.is_new_project) return "new_projects";
  if (p.in_gated_community) return "gated";
  const g = groupOf(p.property_type);
  const renting = p.purpose === "rent" || p.purpose === "lease";
  // Open Plot / Open Land on rent or lease belong to Rent / Lease.
  if (g === "land" && renting && typesFor("rent").some((t) => t.key === p.property_type)) return "rent";
  if (g === "land") return "plots";
  if (g === "commercial") return "commercial";
  if (p.purpose === "rent" || p.purpose === "lease") return "rent";
  return "buy";
}

export const FURNISHING_OPTIONS = [
  ["unfurnished", "Unfurnished"],
  ["semi", "Semi-furnished"],
  ["fully", "Fully furnished"],
];

export const FACING_OPTIONS = [
  ["north", "North"], ["north_east", "North-East"], ["east", "East"], ["south_east", "South-East"],
  ["south", "South"], ["south_west", "South-West"], ["west", "West"], ["north_west", "North-West"],
];

export const AVAILABILITY_OPTIONS = [
  ["ready", "Ready to move"],
  ["under_construction", "Under construction"],
];

/** Amenity keys mirror Property.AMENITY_KEYS on the backend. */
export const AMENITIES = Object.freeze([
  { key: "lift", label: "Lift", groups: ["residential", "commercial"] },
  { key: "power_backup", label: "Power backup", groups: ["residential", "commercial"] },
  { key: "security", label: "24×7 security", groups: ["residential", "commercial"] },
  { key: "cctv", label: "CCTV", groups: ["residential", "commercial"] },
  { key: "parking", label: "Covered parking", groups: ["residential", "commercial"] },
  { key: "visitor_parking", label: "Visitor parking", groups: ["residential", "commercial"] },
  { key: "water_supply", label: "24×7 water", groups: ["residential", "commercial", "land"] },
  { key: "intercom", label: "Intercom", groups: ["residential"] },
  { key: "gym", label: "Gym", groups: ["residential"] },
  { key: "swimming_pool", label: "Swimming pool", groups: ["residential"] },
  { key: "clubhouse", label: "Clubhouse", groups: ["residential"] },
  { key: "play_area", label: "Children's play area", groups: ["residential"] },
  { key: "garden", label: "Garden / park", groups: ["residential"] },
  { key: "gas_pipeline", label: "Piped gas", groups: ["residential"] },
  { key: "rainwater_harvesting", label: "Rainwater harvesting", groups: ["residential", "commercial", "land"] },
  { key: "fire_safety", label: "Fire safety", groups: ["residential", "commercial"] },
  { key: "wifi", label: "Wi-Fi ready", groups: ["residential", "commercial"] },
  { key: "air_conditioning", label: "Air conditioning", groups: ["residential", "commercial"] },
  { key: "cafeteria", label: "Cafeteria", groups: ["commercial"] },
  { key: "conference_room", label: "Conference room", groups: ["commercial"] },
  { key: "loading_bay", label: "Loading bay", groups: ["commercial"] },
  { key: "gated_entry", label: "Gated entry", groups: ["residential", "land"] },
  { key: "boundary_wall", label: "Boundary wall", groups: ["land"] },
  { key: "road_access", label: "Road access", groups: ["land", "commercial"] },
  { key: "electricity_connection", label: "Electricity connection", groups: ["land"] },
  { key: "borewell", label: "Borewell", groups: ["land"] },
]);

export const amenitiesFor = (type) => AMENITIES.filter((a) => a.groups.includes(groupOf(type)));
export const amenityLabel = (key) => AMENITIES.find((a) => a.key === key)?.label || key;

/** Which optional details apply to this property type / purpose / category. */
export function detailFields({ category, property_type: type, purpose }) {
  const g = groupOf(type);
  const building = g !== "land";
  const standalone = ["villa", "house"].includes(type);
  return {
    rooms: g === "residential",
    balconies: g === "residential",
    carpet_area: building,
    plot_area: standalone,
    floor_number: building && !standalone && type !== "warehouse",
    total_floors: building,
    furnishing: building && type !== "warehouse",
    parking: building,
    facing: true,
    property_age_years: building && category !== "new_projects",
    availability: building,
    maintenance_monthly: building,
    security_deposit: purpose === "rent" || purpose === "lease",
    lease_duration_months: purpose === "lease",
    developer_name: category === "new_projects",
    project_name: Boolean(listingCategory(category).needsProject),
    floor_plan: building,
  };
}

export const priceLabel = (purpose) =>
  ({ sale: "Expected price", rent: "Monthly rent", lease: "Lease amount" })[purpose] || "Price";

export const areaLabel = (type) =>
  groupOf(type) === "land" ? "Plot / land area" : "Built-up area";

export const EMPTY_LISTING = Object.freeze({
  category: "buy",
  title: "",
  property_type: "apartment",
  purpose: "sale",
  description: "",
  price: "",
  price_negotiable: false,
  location: "",
  locality: "",
  city: "",
  state: "",
  pincode: "",
  project_name: "",
  developer_name: "",
  bedrooms: "",
  bathrooms: "",
  balconies: "",
  area: "",
  // Unit the three area fields are typed in (form only; sent as sq.ft).
  area_unit: "sqft",
  carpet_area: "",
  plot_area: "",
  floor_number: "",
  total_floors: "",
  furnishing: "",
  parking: "",
  facing: "",
  property_age_years: "",
  availability: "",
  available_from: "",
  maintenance_monthly: "",
  security_deposit: "",
  lease_duration_months: "",
  amenities: [],
  nearby_facilities: "",
  listed_by: "owner",
  agent_name: "",
  latitude: "",
  longitude: "",
  video_url: "",
});

// Map pin and video link (both optional). Coordinates must lie in India,
// video links must be https on YouTube or Vimeo (the API enforces the same).
const VIDEO_RE = /^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be|vimeo\.com|player\.vimeo\.com)\//i;
const inRange = (v, lo, hi) => Number(v) >= lo && Number(v) <= hi;

const INT_FIELDS = {
  bedrooms: [0, 20], bathrooms: [0, 20], balconies: [0, 20], floor_number: [-3, 200],
  total_floors: [1, 200], parking: [0, 50], property_age_years: [0, 200],
  lease_duration_months: [1, 600],
};
const MONEY_FIELDS = ["maintenance_monthly", "security_deposit"];

export const WIZARD_STEPS = Object.freeze([
  { key: "category", label: "Category" },
  { key: "location", label: "Location" },
  { key: "details", label: "Details" },
  { key: "amenities", label: "Amenities" },
  { key: "photos", label: "Photos" },
  { key: "review", label: "Review" },
]);

const blank = (v) => v === "" || v === null || v === undefined;

/** Field errors for one wizard step ({} when the step is valid). */
export function stepErrors(step, form) {
  const e = {};
  const show = detailFields(form);
  if (step === "category") {
    if (form.title.trim().length < 4) e.title = "Give the listing a title of at least 4 characters.";
    if (form.description.trim().length < 10) e.description = "Describe the property in a sentence or two (10+ characters).";
    if (!typesFor(form.category).some((t) => t.key === form.property_type)) e.property_type = "Choose a property type.";
    const legacyOk = (form.purpose === "use" && form.legacyUse) || (form.purpose === "lease" && form.legacyLease);
    if (!listingCategory(form.category).purposes.includes(form.purpose) && !legacyOk)
      e.purpose = "Choose what you want to do.";
  }
  if (step === "location") {
    if (!form.location.trim()) e.location = "Enter the street address or landmark.";
    if (form.city.trim().length < 2) e.city = "Enter the city.";
    if (!form.state) e.state = "Select the state or union territory.";
    if (form.pincode.trim() && !PINCODE_RE.test(form.pincode.replace(/\s|-/g, "")))
      e.pincode = "Enter a valid 6-digit PIN code, or leave it blank.";
    if (show.project_name && !form.project_name.trim())
      e.project_name = form.category === "gated" ? "Enter the community's name." : "Enter the project's name.";
    const hasLat = !blank(form.latitude), hasLng = !blank(form.longitude);
    if (hasLat !== hasLng) e[hasLat ? "longitude" : "latitude"] = "Enter both latitude and longitude, or neither.";
    if (hasLat && !inRange(form.latitude, 6, 37.6)) e.latitude = "Latitude must be in India (6 to 37.6).";
    if (hasLng && !inRange(form.longitude, 68, 97.5)) e.longitude = "Longitude must be in India (68 to 97.5).";
  }
  if (step === "details") {
    if (!(Number(form.price) > 0)) e.price = `Enter the ${priceLabel(form.purpose).toLowerCase()} in rupees.`;
    if (!(Number(form.area) > 0)) e.area = `Enter the ${areaLabel(form.property_type).toLowerCase()} in ${AREA_UNIT_SHORT[form.area_unit] || "sq.ft"}.`;
    else if (Number(toSqft(form.area, form.area_unit)) > 99999999)
      e.area = "That area is too large. Check the number and the unit.";
    for (const [name, [lo, hi]] of Object.entries(INT_FIELDS)) {
      const v = form[name];
      if (blank(v)) continue;
      const n = Number(v);
      if (!Number.isInteger(n) || n < lo || n > hi) e[name] = `Enter a whole number from ${lo} to ${hi}.`;
    }
    for (const name of ["carpet_area", "plot_area"]) {
      if (!blank(form[name]) && !(Number(form[name]) > 0)) e[name] = "Enter an area greater than zero, or leave it blank.";
    }
    for (const name of MONEY_FIELDS) {
      if (!blank(form[name]) && !(Number(form[name]) >= 0)) e[name] = "Enter an amount of zero or more, or leave it blank.";
    }
    if (!e.carpet_area && !blank(form.carpet_area) && Number(form.carpet_area) > Number(form.area))
      e.carpet_area = "Carpet area can't be larger than the built-up area.";
    if (!e.floor_number && !e.total_floors && !blank(form.floor_number) && !blank(form.total_floors)
        && Number(form.floor_number) > Number(form.total_floors))
      e.floor_number = "The floor can't be above the building's total floors.";
    if (form.listed_by !== "owner" && !form.agent_name.trim())
      e.agent_name = form.listed_by === "builder" ? "Enter the builder's name." : "Enter the agent's name.";
  }
  if (step === "amenities") {
    if (form.nearby_facilities.length > 1000) e.nearby_facilities = "Keep this under 1000 characters.";
    if (form.video_url.trim() && !VIDEO_RE.test(form.video_url.trim()))
      e.video_url = "Use an https YouTube or Vimeo link, or leave it blank.";
  }
  return e;
}

/** The API payload: only fields that apply to this category / type. */
export function toPayload(form) {
  const show = detailFields(form);
  const unit = form.area_unit || "sqft";
  const cat = listingCategory(form.category);
  const num = (v) => (blank(v) ? null : Number(v));
  const out = {
    title: form.title.trim(),
    property_type: form.property_type,
    purpose: form.purpose,
    description: form.description.trim(),
    price: form.price,
    price_negotiable: Boolean(form.price_negotiable),
    location: form.location.trim(),
    locality: form.locality.trim(),
    city: form.city.trim(),
    state: form.state,
    pincode: form.pincode.replace(/\s|-/g, ""),
    area: toSqft(form.area, unit),
    is_new_project: Boolean(cat.flags?.is_new_project),
    in_gated_community: Boolean(cat.flags?.in_gated_community),
    project_name: show.project_name ? form.project_name.trim() : "",
    developer_name: show.developer_name ? form.developer_name.trim() : "",
    bedrooms: show.rooms ? num(form.bedrooms) ?? 0 : 0,
    bathrooms: show.rooms ? num(form.bathrooms) ?? 0 : 0,
    balconies: show.balconies ? num(form.balconies) : null,
    carpet_area: show.carpet_area && !blank(form.carpet_area) ? toSqft(form.carpet_area, unit) : null,
    plot_area: show.plot_area && !blank(form.plot_area) ? toSqft(form.plot_area, unit) : null,
    floor_number: show.floor_number ? num(form.floor_number) : null,
    total_floors: show.total_floors ? num(form.total_floors) : null,
    furnishing: show.furnishing ? form.furnishing : "",
    parking: show.parking ? num(form.parking) : null,
    facing: form.facing,
    property_age_years: show.property_age_years ? num(form.property_age_years) : null,
    availability: show.availability ? form.availability : "",
    available_from: show.availability && form.available_from ? form.available_from : null,
    maintenance_monthly: show.maintenance_monthly && !blank(form.maintenance_monthly) ? form.maintenance_monthly : null,
    security_deposit: show.security_deposit && !blank(form.security_deposit) ? form.security_deposit : null,
    lease_duration_months: show.lease_duration_months ? num(form.lease_duration_months) : null,
    amenities: form.amenities.filter((a) => amenitiesFor(form.property_type).some((x) => x.key === a)),
    nearby_facilities: form.nearby_facilities.trim(),
    listed_by: form.listed_by,
    agent_name: form.listed_by !== "owner" ? form.agent_name.trim() : "",
    latitude: blank(form.latitude) ? null : Number(Number(form.latitude).toFixed(6)),
    longitude: blank(form.longitude) ? null : Number(Number(form.longitude).toFixed(6)),
    video_url: form.video_url.trim(),
  };
  return out;
}

/** Form state from an API listing (edit mode). */
export function fromListing(p) {
  const s = (v) => (v === null || v === undefined ? "" : String(v));
  const form = { ...EMPTY_LISTING, category: categoryOfListing(p) };
  for (const key of Object.keys(EMPTY_LISTING)) {
    if (key === "category") continue;
    if (key === "amenities") form.amenities = Array.isArray(p.amenities) ? p.amenities : [];
    else if (key === "price_negotiable") form.price_negotiable = Boolean(p.price_negotiable);
    else if (key === "listed_by") form.listed_by = p.listed_by || "owner";
    else if (key === "area_unit") form.area_unit = "sqft"; // stored in sq.ft
    else form[key] = s(p[key]);
  }
  // Legacy "Personal use" listings may keep that purpose when edited.
  form.legacyUse = p.purpose === "use";
  // Lease is no longer offered for new listings; an existing lease listing
  // keeps that purpose when edited until the owner changes it.
  form.legacyLease = p.purpose === "lease";
  return form;
}

/** Only the fields that changed (edit mode), so an unchanged save sends nothing. */
export function changedFields(payload, original) {
  const out = {};
  for (const [k, v] of Object.entries(payload)) {
    const before = original[k] === undefined && typeof v === "boolean" ? false : original[k];
    const same = Array.isArray(v)
      ? JSON.stringify(v) === JSON.stringify(before || [])
      : String(v ?? "") === String(before ?? "") ||
        (v !== null && v !== "" && before !== null && before !== "" && !isNaN(v) && Number(v) === Number(before));
    if (!same) out[k] = v;
  }
  return out;
}

// -- Browser-side photo checks (the server re-validates the real content) --
export const PHOTO_LIMITS = Object.freeze({ gallery: 12, floorPlans: 3, maxBytes: 5 * 1024 * 1024 });
// Same names and types the server accepts (".jfif" / "image/pjpeg" are JPEGs
// from Windows and older browsers); the server checks the real content.
const PHOTO_EXT = /\.(jpe?g|jfif|jpe|png|webp)$/i;
const PHOTO_MIME = ["image/jpeg", "image/png", "image/webp", "image/jpg", "image/pjpeg", "image/x-png"];

/** "" when the file looks like a JPG, PNG or WEBP photo (size not checked). */
export function photoTypeError(file) {
  if (!file) return "";
  if (!PHOTO_EXT.test(file.name || "") || (file.type && !PHOTO_MIME.includes(file.type)))
    return `"${file.name}" isn't a JPG, PNG or WEBP image.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  return "";
}

export function photoError(file) {
  if (!file) return "";
  const typeErr = photoTypeError(file);
  if (typeErr) return typeErr;
  if (file.size > PHOTO_LIMITS.maxBytes) return `"${file.name}" is larger than 5 MB.`;
  return "";
}
