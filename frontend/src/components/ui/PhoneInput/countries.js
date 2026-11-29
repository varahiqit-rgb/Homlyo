// Country data for the phone input: ISO code, localized name, calling code
// and an on-demand flag URL. Names come from the browser (Intl.DisplayNames)
// and calling codes from libphonenumber-js metadata, so nothing is
// hand-maintained here.

import { getCountries, getCountryCallingCode } from "libphonenumber-js/min";

// Each flag is emitted as its own small SVG file and only downloaded when it
// is actually displayed (`no-inline` keeps them out of the JS bundle).
const FLAG_URLS = import.meta.glob("/node_modules/country-flag-icons/3x2/*.svg", {
  query: "?no-inline",
  import: "default",
  eager: true,
});

const flagByCode = {};
for (const [path, url] of Object.entries(FLAG_URLS)) {
  const code = path.slice(path.lastIndexOf("/") + 1, -4);
  flagByCode[code] = url;
}

export const flagUrl = (iso) => flagByCode[iso] || "";

let regionNames = null;
const countryName = (iso) => {
  try {
    if (!regionNames) regionNames = new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(iso) || iso;
  } catch {
    return iso;
  }
};

let cache = null;

/** [{ iso, name, dial }] sorted by name. Computed once. */
export const getCountryOptions = () => {
  if (!cache) {
    cache = getCountries()
      .map((iso) => ({ iso, name: countryName(iso), dial: getCountryCallingCode(iso) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  return cache;
};

export const DEFAULT_COUNTRY = "IN";

/** Countries pinned above the full list: India first, then the browser's own. */
export const suggestedCountries = () => {
  const out = [DEFAULT_COUNTRY];
  try {
    const region = new Intl.Locale(navigator.language || "").maximize().region;
    if (region && region !== DEFAULT_COUNTRY && getCountries().includes(region)) out.push(region);
  } catch {
    /* no Intl.Locale */
  }
  return out;
};

export const matchesQuery = (c, q) => {
  const needle = q.trim().toLowerCase().replace(/^\+/, "");
  if (!needle) return true;
  return (
    c.name.toLowerCase().includes(needle) ||
    c.iso.toLowerCase() === needle ||
    c.dial.startsWith(needle)
  );
};
