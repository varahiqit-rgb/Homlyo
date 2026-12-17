/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

import { assertProductionApiBaseUrl, resolveApiBaseUrl } from "./api-base-url.js";
import { buildSecurityHeaders, HERO_PRELOAD_SCRIPT } from "./security-headers.js";

// SEO files that need the public site's absolute URL (VITE_SITE_URL, e.g.
// https://www.example.com - set in frontend/.env for production builds).
// Without it nothing is added: the domain is never guessed.
//   * sitemap.xml with the public page(s)
//   * "Sitemap:" line appended to robots.txt
//   * Organization + WebSite JSON-LD on the Home Page (facts only: name,
//     URL, description; no ratings, reviews or invented details)
// The per-page <link rel="canonical"> is set at runtime (src/utils/pageMeta.js).
function siteSeo(siteUrl) {
  const base = (siteUrl || "").trim().replace(/\/+$/, "");
  return {
    name: "homlyo-site-seo",
    apply: "build",
    transformIndexHtml() {
      if (!base) return [];
      const jsonLd = {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Organization",
            "@id": `${base}/#organization`,
            name: "HOMLYO",
            url: `${base}/`,
            logo: `${base}/favicon.svg`,
          },
          {
            "@type": "WebSite",
            "@id": `${base}/#website`,
            name: "HOMLYO",
            url: `${base}/`,
            inLanguage: "en-IN",
            publisher: { "@id": `${base}/#organization` },
            description:
              "Discover, verify and secure property in India from anywhere.",
          },
        ],
      };
      return [
        { tag: "meta", attrs: { property: "og:url", content: `${base}/` }, injectTo: "head" },
        {
          tag: "script",
          attrs: { type: "application/ld+json" },
          children: JSON.stringify(jsonLd),
          injectTo: "head",
        },
      ];
    },
    generateBundle() {
      if (!base) return;
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source:
          '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
          `  <url><loc>${base}/</loc><changefreq>weekly</changefreq></url>\n` +
          "</urlset>\n",
      });
    },
    // public/robots.txt is already in the output folder by now.
    async writeBundle(options) {
      if (!base) return;
      const { appendFile } = await import("node:fs/promises");
      const { join } = await import("node:path");
      await appendFile(join(options.dir, "robots.txt"), `\nSitemap: ${base}/sitemap.xml\n`);
    },
  };
}

// The Home hero photo is the mobile LCP element, but the browser only finds
// it after the app's JavaScript has run. On the Home route only, preload the
// same AVIF candidates <HeroPicture priority> uses (identical srcset/sizes,
// so the browser reuses the download). Browsers without AVIF skip it.
// The hashed URLs go in a <meta>; the inline script itself is constant, so
// the Content-Security-Policy allows it by a fixed hash (security-headers.js).
function heroPreload() {
  let base = "/";
  return {
    name: "homlyo-hero-preload",
    apply: "build",
    configResolved(config) {
      base = config.base || "/";
    },
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const files = Object.keys(ctx.bundle || {});
        const find = (re) => files.find((f) => re.test(f));
        const small = find(/home-hero-640-[\w-]+\.avif$/);
        const large = find(/home-hero-1024-[\w-]+\.avif$/);
        if (!small || !large) return [];
        const srcset = `${base}${small} 640w, ${base}${large} 1024w`;
        return [
          { tag: "meta", attrs: { name: "homlyo-hero-preload", content: srcset }, injectTo: "head" },
          { tag: "script", children: HERO_PRELOAD_SCRIPT, injectTo: "head" },
        ];
      },
    },
  };
}

// SPA fallback for static hosts that only know "serve 404.html for a missing
// file" (GitHub Pages, S3/CloudFront error pages, many shared hosts): a copy
// of the final index.html, so /login, /dashboard or /reset-password?token=...
// still open the app (which then routes them) instead of the host's 404.
// Hosts with rewrites use public/_redirects, public/.htaccess or vercel.json.
function spaFallbackPage() {
  return {
    name: "homlyo-spa-404-fallback",
    apply: "build",
    async writeBundle(options) {
      const { copyFile } = await import("node:fs/promises");
      const { join } = await import("node:path");
      await copyFile(join(options.dir, "index.html"), join(options.dir, "404.html"));
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const apiBaseUrl = resolveApiBaseUrl(env);
  // A production bundle must never point at localhost (or plain http).
  if (command === "build" && mode === "production") assertProductionApiBaseUrl(apiBaseUrl);
  return {
    plugins: [react(), siteSeo(env.VITE_SITE_URL), heroPreload(), spaFallbackPage()],
    // `vite preview` serves the production build with the same security
    // headers the real static host must send (README -> Security headers).
    // Plain http on localhost: no HSTS / upgrade-insecure-requests. The dev
    // server is left without a CSP - Vite's hot reload needs inline scripts.
    preview: {
      headers: buildSecurityHeaders({ apiBaseUrl, https: false, mapTileUrl: env.VITE_MAP_TILE_URL }),
    },
    build: {
      // Don't ship source maps to production browsers.
      sourcemap: false,
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/test/setup.js"],
      css: false,
      // The default "forks" pool fails to spawn workers in this
      // sandboxed environment; "threads" is reliable here.
      pool: "threads",
    },
  };
});
