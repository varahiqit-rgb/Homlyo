// ============================================================
// HOMLYO public information architecture (header mega menus + footer).
// Every `to` is an app route: "search?..." carries real API filters
// (constants/finder.js), "tools/<slug>" and "guides/<slug>" are pages in
// this folder, the rest are existing member pages (sign-in when needed).
// ============================================================

import { RENT_LEASE_LABEL, categoryLabel } from "../constants/categories";
import { propertyTypeLabel } from "../constants/finder";

export const MEGA_MENU = Object.freeze([
  {
    key: "buy",
    label: "Buy",
    tone: "discover",
    eyebrow: "Discover",
    lede: "Homes, plots and commercial space for sale, listed directly by owners, agents and builders.",
    cta: { label: "Search everything for sale", to: "search?category=buy" },
    columns: [
      {
        title: "Homes",
        links: [
          { label: "Apartments", to: "search?category=buy&property_type=apartment" },
          { label: "Independent houses", to: "search?category=buy&property_type=house" },
          { label: "Villas", to: "search?category=buy&property_type=villa" },
          { label: "Builder floors", to: "search?category=buy&property_type=builder_floor" },
        ],
      },
      {
        title: "Land & business",
        links: [
          { label: categoryLabel("plots"), to: "search?category=plots&purpose=sale" },
          { label: "Commercial property", to: "search?category=commercial&purpose=sale" },
          { label: categoryLabel("gated"), to: "search?category=gated&purpose=sale" },
          { label: categoryLabel("new_projects"), to: "projects" },
        ],
      },
      {
        title: "Before you buy",
        links: [
          { label: "Price per sq.ft", to: "tools/price", hint: "Compare asking prices" },
          { label: "Stamp duty & registration", to: "tools/stamp-duty" },
          { label: "Home-buying guide", to: "guides/buying" },
        ],
      },
    ],
  },
  {
    key: "rent",
    label: RENT_LEASE_LABEL,
    tone: "discover",
    eyebrow: "Discover",
    lede: "Homes, offices, shops and warehouses on monthly rent or a longer lease.",
    cta: { label: "Search all rentals and leases", to: "search?category=rent" },
    columns: [
      {
        title: "Homes",
        links: [
          { label: "Apartments for rent", to: "search?category=rent&property_type=apartment" },
          { label: "Independent houses for rent", to: "search?category=rent&property_type=house" },
          { label: "Villas for rent", to: "search?category=rent&property_type=villa" },
          { label: "Furnished homes", to: "search?category=rent&furnishing=fully" },
        ],
      },
      {
        title: "Commercial to rent",
        links: [
          { label: propertyTypeLabel("office"), to: "search?category=rent&property_type=office" },
          { label: "Shops & showrooms", to: "search?category=rent&property_type=shop" },
          { label: "Warehouses", to: "search?category=rent&property_type=warehouse" },
        ],
      },
      {
        title: "Tenants & landlords",
        links: [
          { label: "Renting guide", to: "guides/renting" },
          { label: "Rental yield calculator", to: "tools/rental-yield" },
        ],
      },
    ],
  },
  {
    key: "sell",
    label: "Sell",
    tone: "neutral",
    eyebrow: "Owners, agents & builders",
    lede: "List for free, receive enquiries and visit requests without sharing your phone number.",
    cta: { label: "List a property", to: "add-property" },
    columns: [
      {
        title: "List",
        links: [
          { label: "List a property", to: "add-property" },
          { label: "My properties", to: "my-properties" },
          { label: "Enquiries & site visits", to: "enquiries" },
        ],
      },
      {
        title: "Professionals",
        links: [
          { label: "Verified agent / builder profile", to: "professional" },
          { label: "Selling guide", to: "guides/selling" },
          { label: "Price per sq.ft calculator", to: "tools/price" },
        ],
      },
    ],
  },
  {
    key: "projects",
    label: "Projects",
    tone: "discover",
    eyebrow: categoryLabel("new_projects"),
    lede: "Launches and under-construction projects, as declared by the people who list them.",
    cta: { label: "Browse projects", to: "projects" },
    columns: [
      {
        title: "Browse",
        links: [
          { label: "All new projects", to: "projects" },
          { label: "Under construction", to: "search?category=new_projects&availability=under_construction" },
          { label: "Ready to move", to: "search?category=new_projects&availability=ready" },
          { label: categoryLabel("gated"), to: "search?category=gated" },
        ],
      },
      {
        title: "Due diligence",
        links: [
          { label: "Checking a new project", to: "guides/new-projects" },
          { label: "Investment basics", to: "guides/investment" },
        ],
      },
    ],
  },
  {
    key: "verify",
    label: "Verify",
    tone: "verify",
    eyebrow: "Verify",
    lede: "Independent legal review of ownership documents, and verified agent & builder profiles.",
    cta: { label: "How verification works", to: "verify" },
    columns: [
      {
        title: "Verification",
        links: [
          { label: "How property verification works", to: "verify" },
          { label: "Request verification for my listing", to: "verification" },
          { label: "Track my verification", to: "verification" },
          { label: "Become a verified agent / builder", to: "professional" },
        ],
      },
      {
        title: "Stay safe",
        links: [
          { label: "Document checklist", to: "guides/verification" },
          { label: "Spot a suspicious listing", to: "guides/safety" },
        ],
      },
    ],
  },
  {
    key: "secure",
    label: "Secure",
    tone: "secure",
    eyebrow: "Secure",
    lede: "Protection plans and scheduled inspections for properties you own.",
    cta: { label: "Explore protection", to: "secure" },
    columns: [
      {
        title: "Protection",
        links: [
          { label: "How protection works", to: "secure" },
          { label: "Compare protection plans", to: "security-plans" },
          { label: "My protected properties", to: "security" },
          { label: "Inspections", to: "inspections" },
        ],
      },
      {
        title: "Help",
        links: [
          { label: "Request a callback", to: "support" },
          { label: "Live chat with HOMLYO", to: "messages" },
        ],
      },
    ],
  },
  {
    key: "tools",
    label: "Tools & guides",
    tone: "neutral",
    eyebrow: "Plan with numbers",
    lede: "Free calculators and plain-language guides. Estimates only, never financial or legal advice.",
    cta: { label: "All tools", to: "tools" },
    columns: [
      {
        title: "Calculators",
        links: [
          { label: "Price per sq.ft", to: "tools/price" },
          { label: "Rental yield", to: "tools/rental-yield" },
          { label: "Area converter", to: "tools/area" },
          { label: "Stamp duty & registration", to: "tools/stamp-duty" },
        ],
      },
      {
        title: "Guides",
        links: [
          { label: "First-time buyer", to: "guides/first-time-buyer" },
          { label: "Buying", to: "guides/buying" },
          { label: "Selling", to: "guides/selling" },
          { label: "Renting & leasing", to: "guides/renting" },
          { label: "Choosing a locality", to: "guides/locality" },
          { label: "All guides", to: "guides" },
        ],
      },
    ],
  },
]);

export const FOOTER_COLUMNS = Object.freeze([
  {
    title: "Discover",
    links: [
      { label: "Buy", to: "search?category=buy" },
      { label: RENT_LEASE_LABEL, to: "search?category=rent" },
      { label: "Sell your property", to: "add-property" },
      { label: categoryLabel("plots"), to: "search?category=plots" },
      { label: "Commercial", to: "search?category=commercial" },
      { label: categoryLabel("new_projects"), to: "projects" },
      { label: "Map search", to: "search?view=map" },
      { label: "Explore by area", to: "areas" },
      { label: "Compare", to: "compare" },
    ],
  },
  {
    title: "Verify & secure",
    links: [
      { label: "Property verification", to: "verify" },
      { label: "Verified professionals", to: "professional" },
      { label: "Protection plans", to: "secure" },
      { label: "Report a listing", to: "guides/safety" },
    ],
  },
  {
    title: "Tools & guides",
    links: [
      { label: "All calculators", to: "tools" },
      { label: "All guides", to: "guides" },
      { label: "First-time buyer", to: "guides/first-time-buyer" },
      { label: "Investment basics", to: "guides/investment" },
    ],
  },
  {
    title: "Help",
    links: [
      { label: "Why HOMLYO", to: "why-homlyo" },
      { label: "Support & callbacks", to: "support" },
      { label: "Create an account", to: "register" },
      { label: "Sign in", to: "login" },
    ],
  },
]);
