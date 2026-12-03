// ============================================================
// HOMLYO - PROFESSIONAL SERVICE NAMES
//
// The three services, used consistently everywhere (Home, dashboard,
// sidebar, buttons, notifications, empty states):
//
//   Property Marketplace  - post/discover properties
//   Property Verification - legal/document verification
//   Property Protection   - security/protection for a property
//
// Never confuse these three. Short nav variants exist for tight spaces
// (sidebar, breadcrumbs) but the full name is used everywhere the meaning
// needs to be unambiguous.
// ============================================================

export const SERVICE_NAMES = Object.freeze({
  MARKETPLACE: "Property Marketplace",
  VERIFICATION: "Property Verification",
  PROTECTION: "Property Protection",
});

export const SERVICE_NAMES_SHORT = Object.freeze({
  MARKETPLACE: "Marketplace",
  VERIFICATION: "Verification",
  PROTECTION: "Protection",
});

// Listing-badge wording (Section 2): a property can be Listed without
// being Legally Verified or Protected - these are always shown as
// independent, non-alarming badges, never blockers.
export const LISTING_BADGES = Object.freeze({
  LISTED: "Listed",
  VERIFICATION_PENDING: "Verification Pending",
  LEGALLY_VERIFIED: "Legally Verified",
  PROTECTION_ACTIVE: "Protection Active",
});

// Public-facing name for the marketplace on the Home Page, where visitors
// come to find and search for a property. Inside the app (dashboard,
// sidebar, listings) the service keeps its SERVICE_NAMES.MARKETPLACE name.
// (The constant keeps its original identifier; only the label changed.)
export const PROPERTY_SEARCH = "Property Finder";

export const MARKETPLACE_DISCLAIMER =
  "Marketplace listing does not automatically mean legal verification or property protection has been completed.";

export const FREE_LISTING_LIMIT = 5;
