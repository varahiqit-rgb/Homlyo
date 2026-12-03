// ============================================================
// HOMLYO frontend - which API origin a build talks to
//
// Used by vite.config.js (dev server, `vite build`, `vite preview`) and the
// `npm run security-headers` CLI. Mirrors src/utils/constants.js:
//   VITE_API_BASE_URL unset  -> the production API
//   VITE_API_BASE_URL ""     -> same origin (host proxies /api/ to Django)
//   otherwise                -> that value
//
// Per-mode files (Vite loads only the one for the current mode):
//   .env.development -> `npm run dev`   (http://127.0.0.1:8000)
//   .env.production  -> `npm run build` (https://api.homlyo.com)
// ============================================================

export const PRODUCTION_API_BASE_URL = "https://api.homlyo.com";

export const resolveApiBaseUrl = (env) =>
  env.VITE_API_BASE_URL === undefined ? PRODUCTION_API_BASE_URL : env.VITE_API_BASE_URL;

const LOCAL_HOSTS = /^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\]|.*\.localhost)$/i;

/**
 * Throws unless `url` is safe to bake into a production bundle: empty
 * (same origin) or an https:// URL that is not a loopback/local host.
 */
export function assertProductionApiBaseUrl(url) {
  if (url === "") return url;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`VITE_API_BASE_URL is not a valid URL: ${JSON.stringify(url)}`);
  }
  if (LOCAL_HOSTS.test(parsed.hostname)) {
    throw new Error(
      `Refusing to build for production with a local API (VITE_API_BASE_URL=${url}). ` +
        "Production uses frontend/.env.production; check .env.production.local and the shell environment.",
    );
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`Production VITE_API_BASE_URL must use https:// (got ${url}).`);
  }
  return url;
}
