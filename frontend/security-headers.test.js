import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  apiOrigin,
  buildCsp,
  buildSecurityHeaders,
  HERO_PRELOAD_HASH,
  HERO_PRELOAD_SCRIPT,
} from "./security-headers.js";

const directives = (csp) =>
  Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));

describe("Content-Security-Policy", () => {
  const csp = buildCsp({ apiBaseUrl: "https://api.homlyo.com" });
  const d = directives(csp);

  it("never allows unsafe-inline, unsafe-eval or wildcards", () => {
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|unsafe-hashes/);
    expect(csp).not.toMatch(/(^|\s)\*|https:\/\/\*\.|(^|\s)https:(\s|;|$)/);
    expect(csp).not.toMatch(/\bdata:/);
  });

  it("allows exactly the audited sources", () => {
    expect(d["default-src"]).toEqual(["'self'"]);
    expect(d["script-src"]).toEqual(["'self'", `'${HERO_PRELOAD_HASH}'`, "https://checkout.razorpay.com"]);
    expect(d["style-src"]).toEqual(["'self'", "https://fonts.googleapis.com"]);
    expect(d["font-src"]).toEqual(["'self'", "https://fonts.gstatic.com"]);
    expect(d["img-src"]).toEqual(["'self'", "blob:", "https://api.homlyo.com", "https://tile.openstreetmap.org"]);
    expect(d["connect-src"]).toEqual(["'self'", "https://api.homlyo.com", "https://lumberjack.razorpay.com"]);
    expect(d["frame-src"]).toEqual(["https://api.razorpay.com", "https://www.youtube-nocookie.com", "https://player.vimeo.com"]);
  });

  it("locks down plugins, base, forms and framing", () => {
    expect(d["object-src"]).toEqual(["'none'"]);
    expect(d["base-uri"]).toEqual(["'self'"]);
    expect(d["form-action"]).toEqual(["'self'"]);
    expect(d["frame-ancestors"]).toEqual(["'none'"]);
    expect(d["upgrade-insecure-requests"]).toEqual([]);
  });

  it("allows the inline hero-preload script by its exact hash", () => {
    const expected = createHash("sha256").update(HERO_PRELOAD_SCRIPT, "utf8").digest("base64");
    expect(HERO_PRELOAD_HASH).toBe(`sha256-${expected}`);
    // The script carries no build-specific data (URLs come from a <meta>),
    // so the hash cannot drift between builds.
    expect(HERO_PRELOAD_SCRIPT).not.toMatch(/assets\/|\.avif/);
  });

  it("uses the API origin only, and 'self' for a same-origin API", () => {
    expect(apiOrigin("https://api.example.com/v1/")).toBe("https://api.example.com");
    expect(apiOrigin("")).toBe("");
    const same = directives(buildCsp({ apiBaseUrl: "" }));
    expect(same["connect-src"]).toEqual(["'self'", "https://lumberjack.razorpay.com"]);
    expect(same["img-src"]).toEqual(["'self'", "blob:", "https://tile.openstreetmap.org"]);
    expect(() => buildCsp({ apiBaseUrl: "not a url" })).toThrow(/VITE_API_BASE_URL/);
  });

  it("does not force https on a plain-http local preview", () => {
    expect(buildCsp({ apiBaseUrl: "http://127.0.0.1:8000", https: false })).not.toMatch(
      /upgrade-insecure-requests/
    );
  });
});

describe("security headers", () => {
  it("sends the full set on the HTTPS production host", () => {
    const h = buildSecurityHeaders({ apiBaseUrl: "https://api.homlyo.com" });
    expect(Object.keys(h).sort()).toEqual([
      "Content-Security-Policy", "Cross-Origin-Opener-Policy", "Permissions-Policy",
      "Referrer-Policy", "Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options",
    ]);
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Strict-Transport-Security"]).toBe("max-age=31536000; includeSubDomains");
    expect(h["Permissions-Policy"]).toMatch(/camera=\(\)/);
    // Voice calls: the page itself may use the microphone, embedded frames may not.
    expect(h["Permissions-Policy"]).toMatch(/microphone=\(self\)/);
    // "Use my location" on the listing map.
    expect(h["Permissions-Policy"]).toMatch(/geolocation=\(self\)/);
    expect(h["Permissions-Policy"]).toMatch(/payment=\(self "https:\/\/api\.razorpay\.com"\)/);
    // Payment 3-D Secure popups must keep their opener.
    expect(h["Cross-Origin-Opener-Policy"]).toBe("same-origin-allow-popups");
  });

  it("never sends HSTS over plain http", () => {
    const h = buildSecurityHeaders({ apiBaseUrl: "http://127.0.0.1:8000", https: false });
    expect(h["Strict-Transport-Security"]).toBeUndefined();
  });
});

describe("map tile source", () => {
  it("defaults to OpenStreetMap and accepts a provider template", async () => {
    const { buildCsp, tileOrigin } = await import("./security-headers.js");
    expect(tileOrigin("")).toBe("https://tile.openstreetmap.org");
    expect(tileOrigin("https://tiles.example.com/streets/{z}/{x}/{y}.png?key=abc")).toBe("https://tiles.example.com");
    expect(() => tileOrigin("not a url")).toThrow(/VITE_MAP_TILE_URL/);
    const csp = buildCsp({ apiBaseUrl: "", mapTileUrl: "https://tiles.example.com/{z}/{x}/{y}.png" });
    expect(csp).toMatch(/img-src [^;]*https:\/\/tiles\.example\.com/);
    // The header set (vite preview, npm run security-headers) uses it as well.
    const h = buildSecurityHeaders({ apiBaseUrl: "", mapTileUrl: "https://tiles.example.com/{z}/{x}/{y}.png" });
    expect(h["Content-Security-Policy"]).toMatch(/img-src [^;]*https:\/\/tiles\.example\.com/);
  });
});
