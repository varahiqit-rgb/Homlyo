import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// HOMLYO must behave as a normal website, never as an installable app (PWA).
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const sourceFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return /\.(jsx?|html)$/.test(e.name) && !e.name.endsWith(".test.js") ? [p] : [];
  });

describe("Not an installable app", () => {
  it("index.html links no web app manifest and asks for no app mode", () => {
    const html = readFileSync(join(root, "index.html"), "utf-8");
    expect(html).not.toMatch(/rel=["']manifest["']/);
    expect(html).not.toMatch(/apple-mobile-web-app-capable|mobile-web-app-capable/);
  });

  it("ships no manifest or service worker file", () => {
    for (const f of ["manifest.webmanifest", "manifest.json", "site.webmanifest", "sw.js", "service-worker.js"]) {
      expect(existsSync(join(root, "public", f)), f).toBe(false);
    }
  });

  it("registers no service worker and shows no install prompt", () => {
    const offenders = sourceFiles(join(root, "src")).filter((f) =>
      /serviceWorker\.register|beforeinstallprompt/.test(readFileSync(f, "utf-8")),
    );
    expect(offenders).toEqual([]);
  });
});
