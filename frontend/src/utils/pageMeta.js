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
  login: "Sign In",
  register: "Create Your Account",
  "verify-otp": "Verify Your Account",
  "forgot-password": "Forgot Password",
  "reset-password": "Reset Password",
  dashboard: "Dashboard",
  properties: SERVICE_NAMES_SHORT.MARKETPLACE,
  "property-details": "Property Details",
  "add-property": "Add Property",
  "edit-property": "Edit Property",
  "saved-properties": "Saved Properties",
  verification: "Property Verification",
  security: "Property Protection",
  "security-plans": "Protection Plans",
  "order-review": "Review Order",
  memberships: "Memberships",
  "membership-payment": "Membership Payment",
  orders: "Orders",
  payments: "Payments",
  payment: "Payment",
  "payment-success": "Payment Successful",
  inspections: "Inspections",
  notifications: "Notifications",
  profile: "Profile",
  "staff-visits": "Protection Visits",
  "admin/dashboard": "Admin · Overview",
  "admin/users": "Admin · Users",
  "admin/properties": "Admin · Properties",
  "admin/verifications": "Admin · Verifications",
  "admin/payments": "Admin · Payments",
  "admin/enquiries": "Admin · Enquiries",
  "admin/reports": "Admin · Reports",
  "admin/settings": "Admin · Settings",
};

// Public pages a search engine may index.
const INDEXABLE = new Set(["home", "login", "register"]);

export const titleForPage = (page) => {
  if (page === "home") return HOME_TITLE;
  return TITLES[page] ? `${TITLES[page]} · HOMLYO` : "HOMLYO";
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
  robots.setAttribute("content", INDEXABLE.has(page) ? "index, follow" : "noindex, nofollow");

  const existing = document.head.querySelector('link[rel="canonical"]');
  if (SITE && INDEXABLE.has(page)) {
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
