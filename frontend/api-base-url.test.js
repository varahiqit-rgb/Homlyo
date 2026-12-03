import { describe, expect, it } from "vitest";

import {
  assertProductionApiBaseUrl,
  PRODUCTION_API_BASE_URL,
  resolveApiBaseUrl,
} from "./api-base-url.js";

describe("resolveApiBaseUrl", () => {
  it("falls back to the production API (never localhost) when unset", () => {
    expect(resolveApiBaseUrl({})).toBe("https://api.homlyo.com");
    expect(PRODUCTION_API_BASE_URL).not.toMatch(/localhost|127\.0\.0\.1/);
  });
  it("keeps an explicit value, including empty (same origin)", () => {
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: "http://127.0.0.1:8000" })).toBe("http://127.0.0.1:8000");
    expect(resolveApiBaseUrl({ VITE_API_BASE_URL: "" })).toBe("");
  });
});

describe("assertProductionApiBaseUrl", () => {
  it("accepts the production API and same-origin", () => {
    expect(assertProductionApiBaseUrl("https://api.homlyo.com")).toBe("https://api.homlyo.com");
    expect(assertProductionApiBaseUrl("")).toBe("");
  });
  it.each([
    "http://127.0.0.1:8000",
    "http://localhost:8000",
    "https://localhost",
    "https://127.0.0.1",
    "http://[::1]:8000",
    "http://0.0.0.0:8000",
    "https://app.localhost",
  ])("rejects local API %s", (url) => {
    expect(() => assertProductionApiBaseUrl(url)).toThrow(/local API/);
  });
  it("rejects plain http and invalid URLs", () => {
    expect(() => assertProductionApiBaseUrl("http://api.homlyo.com")).toThrow(/https/);
    expect(() => assertProductionApiBaseUrl("not a url")).toThrow(/not a valid URL/);
  });
});
