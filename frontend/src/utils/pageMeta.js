// Per-page <title>, robots and canonical for the single-page app.
//
// * The title names the page ("Saved Properties · HOMLYO"): browser tabs,
//   history and bookmarks become distinguishable, and screen readers
//   announce where a navigation landed. Labels match the app's navigation.
// * Signed-in pages are private (they need an account), so they are marked
//   noindex; only the public pages may be indexed.
// * <link rel="canonical"> is set only when the public site URL is
//   configured (VITE_SITE_URL); the domain is never guessed.
import { SERVICE_NAMES_SHORT } from "../constants/serviceNames";

const HOME_TITLE = "HOMLYO - Property in India, from anywhere";
const SITE = (import.meta.env?.VITE_SITE_URL || "").trim().replace(/\/+$/, "");

const TITLES = {
  login: "Sign in",
  register: "Create your account",
  "verify-otp": "Verify your account",
  "forgot-password": "Forgot password",
  "reset-password": "Reset password",
  dashboard: "Dashboard",
  properties: "Property Finder",
  marketplace: SERVICE_NAMES_SHORT.MARKETPLACE,
  "my-properties": "My properties",
  enquiries: "Enquiries",
  messages: "Messages",
  settings: "Settings",
  "property-details": "Property details",
  "add-property": "List a property",
  "edit-property": "Edit property",
  "saved-properties": "Saved properties",
  verification: "Property Verification",
  security: "Property Protection",
  "security-plans": "Protection plans",
  "order-review": "Review order",
  memberships: "Memberships",
  "membership-payment": "Membership payment",
  orders: "Orders",
  payments: "Payments",
  payment: "Payment",
  "payment-success": "Payment successful",
  inspections: "Inspections",
  notifications: "Notifications",
  profile: "Profile",
  "staff-visits": "Protection visits",
  "admin/dashboard": "Admin · Overview",
  "admin/users": "Admin · Users",
  "admin/properties": "Admin · Properties",
  "admin/verifications": "Admin · Verifications",
  "admin/payments": "Admin · Payments",
  "admin/enquiries": "Admin · Website enquiries",
  "admin/listing-enquiries": "Admin · Listing enquiries",
  "admin/chat": "Admin · Support chat",
  "admin/reports": "Admin · Reports",
  "admin/settings": "Admin · Settings",
  "admin/professionals": "Admin · Agents & builders",
  "admin/listing-reports": "Admin · Listing reports",
  "admin/callbacks": "Admin · Callback requests",
  // Public site
  search: "Search properties",
  projects: "New Projects",
  compare: "Compare properties",
  recent: "Recently viewed properties",
  tools: "Property calculators",
  guides: "Property guides",
  verify: "Property and professional verification",
  secure: "Property Protection",
  support: "Support and callbacks",
  "why-homlyo": "Why HOMLYO",
  areas: "Explore by area",
  area: "Area",
  insights: "Listing insights",
  property: "Property",
  professional: "Agent or builder profile",
  // Member services
  "saved-searches": "Saved searches",
  "site-visits": "Site visits",
  callbacks: "Callback requests",
  "not-found": "Page not found",
};

// Detail routes ("property/12", "tools/price") take the title of their base
// page; the page itself may refine document.title once its data loads.
const DETAIL_BASES = new Set(["property", "professional", "tools", "guides", "area"]);
const baseOf = (page) => {
  const [base, param] = String(page).split("/");
  return param && DETAIL_BASES.has(base) ? base : page;
};

// Public pages a search engine may index.
const INDEXABLE = new Set([
  "home", "login", "register", "search", "projects", "tools", "guides", "verify", "secure", "support",
  "why-homlyo", "property", "professional", "areas", "area",
]);
const isIndexable = (page) => INDEXABLE.has(page) || INDEXABLE.has(baseOf(page));

export const titleForPage = (page) => {
  if (page === "home") return HOME_TITLE;
  const title = TITLES[page] || TITLES[baseOf(page)];
  return title ? `${title} · HOMLYO` : "HOMLYO";
};

const upsert = (selector, create) => {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  return el;
};

export function applyPageMeta(page) {
  if (typeof document === "undefined") return;
  document.title = titleForPage(page);

  const robots = upsert('meta[name="robots"]', () => {
    const m = document.createElement("meta");
    m.setAttribute("name", "robots");
    return m;
  });
  robots.setAttribute("content", isIndexable(page) ? "index, follow" : "noindex, nofollow");

  const existing = document.head.querySelector('link[rel="canonical"]');
  if (SITE && isIndexable(page)) {
    const link = upsert('link[rel="canonical"]', () => {
      const l = document.createElement("link");
      l.setAttribute("rel", "canonical");
      return l;
    });
    link.setAttribute("href", page === "home" ? `${SITE}/` : `${SITE}/${page}`);
  } else if (existing) {
    existing.remove();
  }
}
