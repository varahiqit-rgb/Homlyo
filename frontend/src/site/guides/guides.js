// ============================================================
// HOMLYO guides - general information for property in India.
// Written to be accurate without being state-specific; every guide says
// that rules differ by state and that it is not legal / tax advice.
// `links` point to real HOMLYO features only.
// ============================================================

export const GUIDES = Object.freeze([
  {
    slug: "first-time-buyer",
    title: "Buying your first home: a step-by-step plan",
    audience: "First-time buyers",
    summary: "Budget, shortlisting, visits, document checks and registration, in the order you’ll actually do them.",
    art: ["keys", "golden", 1],
    readMins: 8,
    sections: [
      {
        heading: "1. Work out a budget you can live with",
        body: "Decide the total you can commit before you look, and include every one-time cost on top of the price. A budget written down first stops a viewing from changing it.",
        points: [
          "Keep an emergency fund of at least a few months’ expenses outside the purchase budget.",
          "Add one-time costs: stamp duty, registration, legal fees, brokerage if any, society transfer charges, moving and furnishing.",
          "Remember the running costs: maintenance, property tax, insurance and utilities.",
        ],
        tool: { label: "Stamp duty & registration calculator", to: "tools/stamp-duty" },
      },
      {
        heading: "2. Compare asking prices",
        body: "Look at what similar homes in the same locality are asking per sq.ft before you shortlist. A price far from the area’s range deserves a question.",
        points: [
          "Compare carpet area with carpet area, built-up with built-up.",
          "Area pages on HOMLYO show the asking-price range once enough listings exist.",
        ],
        tool: { label: "Price per sq.ft calculator", to: "tools/price" },
      },
      {
        heading: "3. Shortlist and visit",
        body: "Shortlist by commute, schools, hospitals and daily needs first, then by the home itself. Visit at different times of day: traffic, noise, water supply and light change a lot.",
        points: [
          "Save listings and searches on HOMLYO to get alerts when new matches are listed.",
          "Use Compare to line up price, size, floor, age and amenities side by side.",
          "Request a site visit from the listing; the owner confirms the day and time.",
        ],
        tool: { label: "Search properties", to: "search" },
      },
      {
        heading: "4. Check the documents before you pay anything",
        body: "Ask for copies of the title documents and check them with a lawyer before paying a token amount. For a resale home this usually means the chain of sale deeds, encumbrance certificate, tax receipts and society NOC; for a new project, the RERA registration and approvals.",
        points: [
          "Match the seller’s name and the property description across every document.",
          "Never pay a large advance to someone you have not met, in cash, or to a third party’s account.",
        ],
        tool: { label: "Document checklist", to: "guides/verification" },
      },
      {
        heading: "5. Agreement, payment and registration",
        body: "Sign an agreement for sale that records the price, payment schedule, possession date and penalties. Stamp duty and registration are paid when the sale deed is registered at the sub-registrar office; the deed is your proof of ownership.",
        points: [
          "Pay through traceable bank transfers and keep every receipt.",
          "After registration, apply for mutation of records and transfer of utilities and society membership.",
        ],
        tool: { label: "Stamp duty estimate", to: "tools/stamp-duty" },
      },
    ],
  },
  {
    slug: "buying",
    title: "Buying a resale or new property: what to check",
    audience: "Buyers",
    summary: "The differences between resale and new-project purchases, and the checks that matter for each.",
    art: ["documents", "golden", 3],
    readMins: 6,
    sections: [
      {
        heading: "Resale homes",
        body: "You are buying from an existing owner, so the focus is the title: can this person legally sell, and is the property free of mortgages or disputes?",
        points: [
          "Chain of title deeds going back as far as your lawyer advises (often 30 years).",
          "Encumbrance certificate for the same period, to see any registered mortgage or charge.",
          "Up-to-date property tax and utility receipts; society NOC and dues statement for apartments.",
          "If it is mortgaged, how the mortgage will be cleared and the original documents released.",
        ],
      },
      {
        heading: "New and under-construction projects",
        body: "You are relying on the builder to finish and hand over, so check the project as much as the flat.",
        points: [
          "RERA registration number, and the project page on your state’s RERA website (approvals, timeline, complaints).",
          "Building plan approval, land title and commencement certificate; occupancy certificate before you move in.",
          "What exactly is included in the price: parking, club, maintenance deposit, GST.",
        ],
        tool: { label: "Checking a new project", to: "guides/new-projects" },
      },
      {
        heading: "On HOMLYO",
        body: "A “Legally verified” badge means HOMLYO’s legal team reviewed the documents the owner uploaded. It is a useful signal, not a substitute for your own lawyer’s opinion on the deal you sign.",
      },
    ],
  },
  {
    slug: "selling",
    title: "Selling a property: prepare, price and close",
    audience: "Owners",
    summary: "Get documents ready, set a price from evidence, handle enquiries and visits, and close the sale cleanly.",
    art: ["for-sale", "golden", 1],
    readMins: 6,
    sections: [
      {
        heading: "Get your papers ready first",
        body: "Buyers and their lawyers will ask for title documents, tax receipts and (for apartments) the society NOC. Having them ready shortens the sale.",
        points: [
          "Sale deed and earlier title documents, encumbrance certificate, latest tax and utility receipts.",
          "If the property is mortgaged, a statement showing the outstanding amount and how it will be cleared.",
        ],
        tool: { label: "Ask HOMLYO to verify my listing", to: "verification" },
      },
      {
        heading: "Price from evidence",
        body: "Compare recent listings of similar size, age and floor in the same locality, and check the government guideline value, because stamp duty is charged on the higher of the two.",
        tool: { label: "Price per sq.ft calculator", to: "tools/price" },
      },
      {
        heading: "List well",
        body: "Real photos of every room, the floor plan, carpet and built-up area, floor, facing, parking and the exact locality help serious buyers self-select.",
        points: [
          "On HOMLYO your phone number is never shown; buyers send enquiries and visit requests to your dashboard.",
          "Add a map pin so buyers can judge the location before visiting.",
        ],
        tool: { label: "List a property", to: "add-property" },
      },
      {
        heading: "Closing",
        body: "Agree the price, payment schedule and handover date in writing. Receive payments by bank transfer. Capital gains tax may apply; speak to a tax adviser before the sale.",
      },
    ],
  },
  {
    slug: "renting",
    title: "Renting and leasing: for tenants and landlords",
    audience: "Tenants & landlords",
    summary: "Agreements, deposits, police verification and move-in checks for homes and commercial spaces.",
    art: ["interiors", "golden", 27],
    readMins: 5,
    sections: [
      {
        heading: "The agreement",
        body: "Put everything in a written rent or lease agreement: rent, deposit, term, notice period, lock-in, annual increase, who pays maintenance and repairs, and the condition of fittings.",
        points: [
          "Residential agreements are commonly made for 11 months and renewed; longer leases usually have to be registered. Rules vary by state.",
          "Commercial leases are typically longer (3–9 years) with a lock-in period and escalation clause.",
        ],
      },
      {
        heading: "Deposit and payments",
        body: "Agree the security deposit and how deductions at move-out are decided. Pay rent by bank transfer so there is a record.",
        tool: { label: "Rental yield calculator", to: "tools/rental-yield" },
      },
      {
        heading: "Move-in checklist",
        body: "Photograph every room on day one and list fittings and their condition in an annexure signed by both sides. Many cities require tenant police verification; landlords should complete it.",
      },
    ],
  },
  {
    slug: "verification",
    title: "Property document checklist",
    audience: "Buyers & owners",
    summary: "Which documents prove ownership, and what HOMLYO’s Property Verification asks owners to upload.",
    art: ["documents", "day", 1],
    readMins: 5,
    sections: [
      {
        heading: "Documents that usually matter",
        points: [
          "Title / sale deed (and earlier deeds in the chain of ownership).",
          "Encumbrance certificate for the relevant period.",
          "Property tax receipts and utility bills in the owner’s name.",
          "Khata / mutation extract or the equivalent local record.",
          "For apartments: society share certificate or NOC; for new projects: RERA registration, approved plan, occupancy certificate.",
          "Identity proof of the seller matching the name on the title.",
        ],
      },
      {
        heading: "HOMLYO Property Verification",
        body: "Owners can opt in from their dashboard. They upload an ownership document and an address proof (identity proof optional); the legal team reviews them and either approves, or explains what needs correcting. Documents are private: only the owner and the legal team can open them, and only the last four Aadhaar digits are ever collected.",
        tool: { label: "How verification works", to: "verify" },
      },
    ],
  },
  {
    slug: "safety",
    title: "Spotting a suspicious listing",
    audience: "Everyone",
    summary: "Common warning signs, how to protect your money, and how to report a listing to HOMLYO.",
    art: ["caution", "day", 1],
    readMins: 4,
    sections: [
      {
        heading: "Warning signs",
        points: [
          "A price far below similar listings in the same locality.",
          "Pressure to pay a token or “booking amount” before you have seen the property or the documents.",
          "Requests to pay in cash, by gift card, or to an account in someone else’s name.",
          "The lister can’t show the property in person, or the documents don’t match their name.",
          "Photos that appear on other listings with different addresses.",
        ],
      },
      {
        heading: "Protect yourself",
        points: [
          "Visit in person and meet the owner; check the documents with your own lawyer.",
          "Use HOMLYO messages and visit requests: they keep a record and don’t expose your phone number.",
          "Never share OTPs, passwords or bank PINs with anyone.",
        ],
      },
      {
        heading: "Report it",
        body: "On any listing, choose “Report this listing”, pick a reason and add details. HOMLYO admins review every report; the lister is not told who reported them.",
      },
    ],
  },
  {
    slug: "new-projects",
    title: "Checking a new project before you book",
    audience: "Buyers",
    summary: "RERA, approvals, the builder’s track record and what the price really includes.",
    art: ["new-projects", "dusk", 33],
    readMins: 5,
    sections: [
      {
        heading: "RERA first",
        body: "Most residential projects above a minimum size must be registered with the state Real Estate Regulatory Authority. Search the RERA number on your state’s RERA website and read the declared completion date, approvals and any complaints.",
      },
      {
        heading: "Builder and approvals",
        points: [
          "Past projects: were they delivered on time, and do residents report problems?",
          "Land title, approved building plan and commencement certificate.",
        ],
      },
      {
        heading: "The real price",
        body: "Ask for a written cost sheet: base price, floor-rise, parking, club, maintenance deposit, GST and registration. Compare carpet area, not just super built-up area.",
        tool: { label: "Price per sq.ft calculator", to: "tools/price" },
      },
      {
        heading: "On HOMLYO",
        body: "“New project” and “gated community” labels are declared by the person who lists the property. Verified builder profiles show that HOMLYO has checked the builder’s RERA registration and company documents.",
      },
    ],
  },
  {
    slug: "investment",
    title: "Property as an investment: the basics",
    audience: "Investors",
    summary: "Rental yield, holding costs, liquidity and tax, so you can compare property with other options honestly.",
    art: ["investment", "day", 1],
    readMins: 5,
    sections: [
      {
        heading: "Returns come from two places",
        body: "Rent (yield) and price growth. Gross rental yield on Indian homes is often modest, so check the net figure after maintenance, tax, repairs and empty months.",
        tool: { label: "Rental yield calculator", to: "tools/rental-yield" },
      },
      {
        heading: "Costs and liquidity",
        points: [
          "One-time costs (stamp duty, registration, brokerage) reduce returns if you sell within a few years.",
          "Selling property can take months; it is not easy to sell part of it.",
          "Maintenance, property tax and insurance continue whether or not it is rented.",
        ],
      },
      {
        heading: "Tax",
        body: "Rental income and capital gains are taxable, and rules change. Speak to a tax adviser before you buy or sell.",
      },
    ],
  },
  {
    slug: "locality",
    title: "Choosing a locality",
    audience: "Buyers & tenants",
    summary: "A practical checklist for comparing neighbourhoods before you compare homes.",
    art: ["gated-communities", "golden", 37],
    readMins: 4,
    sections: [
      {
        heading: "Daily life",
        points: [
          "Commute time at peak hours to work and school, not the distance.",
          "Hospitals, pharmacies, groceries and public transport within walking or short driving distance.",
          "Water supply, power cuts and flooding in the monsoon: ask residents.",
        ],
      },
      {
        heading: "The future",
        points: [
          "Planned infrastructure (metro, roads) from official sources rather than advertisements.",
          "Zoning: what can be built on the empty plots around you.",
        ],
      },
      {
        heading: "On HOMLYO",
        body: "Listings with a map pin show their location on the map and a link to nearby places in OpenStreetMap, so you can see schools, hospitals and transport around them.",
        tool: { label: "Search on the map", to: "search?view=map" },
      },
    ],
  },
]);

export const guideBySlug = (slug) => GUIDES.find((g) => g.slug === slug) || null;
