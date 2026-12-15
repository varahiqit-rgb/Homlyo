import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Every app path (/login, /dashboard, /reset-password?token=...) must reach
// index.html on the static host, or a refresh / e-mail link shows the host's
// 404 instead of the app. These files configure that for common hosts.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf-8");

describe("SPA fallback for static hosts", () => {
  it("Netlify / Cloudflare Pages rewrite everything to index.html with 200", () => {
    expect(read("public/_redirects")).toMatch(/^\/\*\s+\/index\.html\s+200\s*$/m);
  });

  it("Apache serves index.html for any path that is not a real file", () => {
    const h = read("public/.htaccess");
    expect(h).toMatch(/RewriteCond %\{REQUEST_FILENAME\} !-f/);
    expect(h).toMatch(/RewriteRule \. \/index\.html \[L\]/);
  });

  it("Vercel rewrites to index.html", () => {
    const cfg = JSON.parse(read("vercel.json"));
    expect(cfg.rewrites).toContainEqual({ source: "/(.*)", destination: "/index.html" });
  });

  it("the build also writes 404.html for hosts that only support an error page", () => {
    expect(read("vite.config.js")).toMatch(/spaFallbackPage\(\)/);
    expect(existsSync(join(root, "public", "404.html"))).toBe(false); // generated, never hand-edited
  });
});
