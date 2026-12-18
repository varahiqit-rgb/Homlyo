# HOMLYO UI copy standard

This standard applies to all user-facing text in the web app: buttons, headings, labels,
badges, menus, page titles, form hints, empty states, toasts and error messages.
`src/copyStandard.test.js` enforces the main rules.

## 1. Sentence case everywhere

Capitalise only the first word and any proper noun.

| Use                          | Don't use                     |
| ---------------------------- | ----------------------------- |
| List a property              | Add Property                  |
| Saved properties             | Saved Properties              |
| Request a security assessment | Request a Security Assessment |
| Under review                 | Under Review by Legal Team    |
| For sale · For rent          | For Sale · For Rent           |

### Always capitalised

- **HOMLYO**: always in capitals, including in "HOMLYO Support".
- **Acronyms**: API, OTP, URL, EMI, GST, PIN, PAN, UPI, RERA, NRI, PDF, JPG, PNG, ID, IFSC.
- **Proper names**: Indian states and cities, Aadhaar, Google, WhatsApp, Razorpay.
- **Named HOMLYO services**: Property Marketplace, Property Verification, Property Protection,
  Property Finder. When used on its own, "Marketplace" keeps its capital because it names the service.
- **Membership plan names**: Basic, Standard, Premium.

The service name keeps its capitals, but the words around it don't:
"Property Protection plans", "Explore protection plans".

### Category names (Title Case)

Property type and listing category names are names, so every word is capitalised,
on both sides of a slash: Office Space, Shop / Showroom, Warehouse / Godown, Open Plot,
Open Land, Agricultural Land, Independent House, Builder Floor, Plots & Lands, Rent / Lease,
New Projects, Gated Communities. Take them from `src/constants/finder.js` (`PROPERTY_TYPES`,
`propertyTypeLabel`) and `src/constants/categories.js` (`categoryLabel`, `RENT_LEASE_LABEL`)
instead of retyping them. Stored values (`office`, `plot`, `open_land`, ...) never change.
Purposes stay sentence case ("For sale", "For rent"), as do descriptive phrases around a
name ("Independent houses for rent").

### Status labels and badges

Status labels and badges are sentence case too: "Legally verified", "Verification pending",
"Protection active", "Inspection scheduled", "Needs correction".

When a sentence refers to a badge by name, put it in curly quotes:
Approved listings show “Legally verified”.

## 2. Grammar and tone

- Use Indian English spelling for prose (authorised, finalising, centre), but keep the existing
  spelling of product words that are already established.
- Address the user as "you". Say "we" for HOMLYO. Don't say "the user".
- Error messages say what happened and what to do next:
  "We couldn't send the code. Please try again."
  Never show raw technical text such as HTTP codes, stack traces or field keys.
- Avoid ALL-CAPS text in the copy itself. Use CSS `text-transform` only for small eyebrow labels.
- Plurals: write "1 property" and "2 properties". Avoid "property(s)".
- Use the ellipsis character (…) for progress text: "Uploading…", "Saving…".

## 3. Consistent terms across Owner, Agent and Builder screens

| Concept                       | Term                                                       |
| ----------------------------- | ---------------------------------------------------------- |
| Creating a listing            | **List a property** (not Add property or Post property)    |
| The account's own listings    | **My properties**                                          |
| Signing in and out            | **Sign in** / **Sign out** (not Log in or Login)           |
| Creating an account           | **Create account**                                         |
| Message to a lister           | **Enquiry** (Indian English)                               |
| Legal check                   | **Property Verification** (service) / **verification** (process) |
| Verification statuses         | Not requested · Submitted · Under review · Additional information required · Rejected · Approved |
| Verified badge                | **Legally verified**                                       |

## 4. What this standard never changes

The following are not display copy, so this standard never changes them:

- API field names, query parameters and JSON keys
- database values, enum values and Django `choices` keys
- routes and URLs, permission IDs and role keys
- legal, verification and payment messages: their meaning stays exactly the same, and only
  capitalisation and obvious typos may be fixed
- backend model `choices` display labels: changing them would need a migration, so they are
  left as they are until a planned migration

## 5. Contact number

HOMLYO's phone number is shown as **+91 83281 43084**. It always links to
`tel:+918328143084`, and the `src/constants/contact.js` component is the single place it is defined.

- Don't label the number as WhatsApp.
- Don't add an email address that isn't configured.
