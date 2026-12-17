// ============================================================
// HOMLYO frontend - HTTP security headers (Content-Security-Policy & co.)
//
// The single source of truth for the headers the static host must send
// with the built app (index.html and assets). Used by:
//   * `vite preview` (vite.config.js) - the local production-build server
//   * `npm run security-headers`      - prints the exact values to configure
//                                        on the real host (see README)
//   * security-headers.test.js
//
// What the app actually loads (audited):
//   scripts  - own bundle; one constant inline script (hero image preload,
//              allowed by its SHA-256 hash - no 'unsafe-inline'); Razorpay
//              Checkout from https://checkout.razorpay.com (payments only)
//   styles   - own CSS; Google Fonts CSS (fonts.googleapis.com). The app
//              has no inline <style> elements; React `style` props are
//              applied through the CSSOM, which CSP does not restrict. So
//              no 'unsafe-inline'. Razorpay Checkout also tries to add an
//              inline <style> and style attributes to the page; those are
//              refused, and the checkout was verified to render identically
//              (it positions itself through the CSSOM).
//   fonts    - fonts.gstatic.com
//   API      - VITE_API_BASE_URL (fetch + listing photos under /media/);
//              empty = same origin ('self')
//   images   - own assets, API media, blob: (private documents / visit
//              photos are fetched with the session and opened as blob URLs)
//   map      - OpenStreetMap raster tiles (tile.openstreetmap.org) for the
//              property map; images only, no scripts. Production traffic
//              should move to a tile provider that permits it (OSM tile
//              usage policy) - set VITE_MAP_TILE_URL.
//   frames   - Razorpay Checkout's payment window (api.razorpay.com)
//   Razorpay - its checkout script also posts telemetry to
//              lumberjack.razorpay.com; allowed (that script already runs
//              with full page trust, so blocking it would add no protection
//              and could only risk the payment flow).
// No eval, no runtime <style> injection, no other third parties.
// ============================================================

import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// Inline, constant on purpose: the hashed hero URLs are read from
// <meta name="homlyo-hero-preload">, so this text (and its hash) never
// changes between builds. See heroPreload() in vite.config.js.
export const HERO_PRELOAD_SCRIPT =
  "(function(){var m=document.querySelector('meta[name=\"homlyo-hero-preload\"]');" +
  "if(!m||location.pathname.replace(/\\/+$/,'')!=='')return;" +
  "var l=document.createElement('link');l.rel='preload';l.as='image';l.type='image/avif';" +
  "l.setAttribute('imagesrcset',m.content);l.setAttribute('imagesizes','100vw');" +
  "l.setAttribute('fetchpriority','high');document.head.appendChild(l);})();";

export const HERO_PRELOAD_HASH =
  "sha256-" + createHash("sha256").update(HERO_PRELOAD_SCRIPT, "utf8").digest("base64");

const RAZORPAY_SCRIPT = "https://checkout.razorpay.com";
const RAZORPAY_FRAME = "https://api.razorpay.com";
const RAZORPAY_TELEMETRY = "https://lumberjack.razorpay.com";
const GOOGLE_FONTS_CSS = "https://fonts.googleapis.com";
const GOOGLE_FONTS_FILES = "https://fonts.gstatic.com";
export const MAP_TILES = "https://tile.openstreetmap.org";
// Click-to-play video tours on property pages (no-cookie / do-not-track players).
export const VIDEO_FRAMES = ["https://www.youtube-nocookie.com", "https://player.vimeo.com"];

/** Origin of the map tile source (VITE_MAP_TILE_URL may be a {z}/{x}/{y} template). */
export const tileOrigin = (tileUrl) => {
  const value = (tileUrl || "").trim();
  if (!value) return MAP_TILES;
  try {
    return new URL(value.replace(/\{[xyz]\}/g, "0")).origin;
  } catch {
    throw new Error(`VITE_MAP_TILE_URL is not a valid URL: ${JSON.stringify(value)}`);
  }
};

/** "https://api.example.com/" -> "https://api.example.com"; "" -> "" (same origin). */
export const apiOrigin = (apiBaseUrl) => {
  const value = (apiBaseUrl || "").trim();
  if (!value) return "";
  try {
    return new URL(value).origin;
  } catch {
    throw new Error(`VITE_API_BASE_URL is not a valid URL: ${JSON.stringify(value)}`);
  }
};

/**
 * The Content-Security-Policy string.
 * `https` adds upgrade-insecure-requests (production over HTTPS only - on a
 * local http:// preview it would rewrite http API calls to https).
 */
export function buildCsp({ apiBaseUrl = "", https = true, mapTileUrl = process.env.VITE_MAP_TILE_URL } = {}) {
  const api = apiOrigin(apiBaseUrl);
  const withApi = (...sources) => (api ? [...sources, api] : sources);
  const directives = [
    ["default-src", "'self'"],
    ["script-src", "'self'", `'${HERO_PRELOAD_HASH}'`, RAZORPAY_SCRIPT],
    ["style-src", "'self'", GOOGLE_FONTS_CSS],
    ["font-src", "'self'", GOOGLE_FONTS_FILES],
    ["img-src", ...withApi("'self'", "blob:"), tileOrigin(mapTileUrl)],
    ["connect-src", ...withApi("'self'"), RAZORPAY_TELEMETRY],
    ["frame-src", RAZORPAY_FRAME, ...VIDEO_FRAMES],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
    ...(https ? [["upgrade-insecure-requests"]] : []),
  ];
  return directives.map((d) => d.join(" ")).join("; ");
}

/**
 * Every header the static host should send for the app's files.
 * `hsts` only on the HTTPS production host (never on http:// or localhost).
 */
export function buildSecurityHeaders({ apiBaseUrl = "", https = true, hsts = https, mapTileUrl } = {}) {
  const headers = {
    "Content-Security-Policy": buildCsp({ apiBaseUrl, https, mapTileUrl }),
    "X-Content-Type-Options": "nosniff",
    // Full URL for same-origin requests, only the origin cross-origin: the
    // /reset-password?token=... query never leaves the site.
    "Referrer-Policy": "strict-origin-when-cross-origin",
    // Nothing in the app uses these. "payment" stays available to the page
    // and Razorpay's checkout frame; "microphone" only to HOMLYO's own pages
    // (voice calls in Live Chat) and "geolocation" likewise ("Use my
    // location" on the listing map), never to embedded frames.
    "Permissions-Policy": [
      "accelerometer=()", "autoplay=()", "camera=()", "display-capture=()",
      "geolocation=(self)", "gyroscope=()", "magnetometer=()", "microphone=(self)",
      "midi=()", "usb=()", "browsing-topics=()",
      `payment=(self "${RAZORPAY_FRAME}")`,
    ].join(", "),
    // frame-ancestors 'none' is the modern control; this covers old browsers.
    "X-Frame-Options": "DENY",
    // Cross-origin pages that open HOMLYO get no handle on it. Not plain
    // "same-origin": card payments can open a bank 3-D Secure step in a
    // popup, which must keep its opener to hand the result back.
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  };
  if (hsts) {
    // Same value the Django API uses in production (SECURE_HSTS_SECONDS).
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}

// ------------------------------------------------------------
// CLI:  npm run security-headers [-- --mode production] [-- --http]
// Prints the exact headers for the API origin this build uses (from
// frontend/.env* via Vite's loadEnv), ready to copy into the host's config.
// ------------------------------------------------------------

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { loadEnv } = await import("vite");
  const args = process.argv.slice(2);
  const mode = args.includes("--mode") ? args[args.indexOf("--mode") + 1] : "production";
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const { resolveApiBaseUrl } = await import("./api-base-url.js");
  const apiBaseUrl = resolveApiBaseUrl(env);
  const https = !args.includes("--http");
  console.log(`# HOMLYO frontend security headers (mode=${mode}, API=${apiOrigin(apiBaseUrl) || "same origin"}, ${https ? "HTTPS" : "HTTP"})`);
  for (const [name, value] of Object.entries(buildSecurityHeaders({ apiBaseUrl, https, mapTileUrl: env.VITE_MAP_TILE_URL }))) {
    console.log(`${name}: ${value}`);
  }
}
