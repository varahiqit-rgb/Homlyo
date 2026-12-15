import { describe, it, expect, vi, afterEach } from "vitest";

import { apiGet } from "./api";
import { STORAGE_KEYS } from "../utils/constants";

const json = (status, body) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("token refresh across tabs", () => {
  it("uses the token pair another tab just stored instead of logging out", async () => {
    window.localStorage.setItem(STORAGE_KEYS.access, "old-access");
    window.localStorage.setItem(STORAGE_KEYS.refresh, "old-refresh");
    const onLogout = vi.fn();
    window.addEventListener("homlyo:auth-logout", onLogout);

    const fetchMock = vi.fn((url, config) => {
      if (url.endsWith("/api/accounts/token/refresh/")) {
        // Meanwhile the other tab rotated the refresh token and saved a new pair;
        // our (now blacklisted) refresh token is rejected.
        window.localStorage.setItem(STORAGE_KEYS.access, "new-access");
        window.localStorage.setItem(STORAGE_KEYS.refresh, "new-refresh");
        return json(401, { detail: "Token is blacklisted" });
      }
      const auth = config.headers.Authorization;
      return auth === "Bearer new-access" ? json(200, { ok: true }) : json(401, { detail: "expired" });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiGet("/api/accounts/me/")).resolves.toEqual({ ok: true });
    expect(onLogout).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(STORAGE_KEYS.refresh)).toBe("new-refresh");
    window.removeEventListener("homlyo:auth-logout", onLogout);
  });
});

describe("expired session", () => {
  it("still loads public data as a visitor once the refresh token is rejected", async () => {
    await new Promise((r) => setTimeout(r, 0)); // let the previous refresh cycle reset
    window.localStorage.setItem(STORAGE_KEYS.access, "stale-access");
    window.localStorage.setItem(STORAGE_KEYS.refresh, "stale-refresh");
    const onLogout = vi.fn();
    window.addEventListener("homlyo:auth-logout", onLogout);
    const fetchMock = vi.fn((url, config) => {
      if (url.endsWith("/api/accounts/token/refresh/")) return json(401, { detail: "Token is invalid" });
      if (config.headers.Authorization) return json(401, { detail: "expired" });
      return url.includes("/me/") ? json(401, { detail: "Login required" }) : json(200, { results: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiGet("/api/properties/properties/")).resolves.toEqual({ results: [] });
    expect(onLogout).toHaveBeenCalled();
    // A members-only read still fails after the anonymous retry.
    window.localStorage.setItem(STORAGE_KEYS.access, "stale-access");
    window.localStorage.setItem(STORAGE_KEYS.refresh, "stale-refresh");
    await expect(apiGet("/api/accounts/me/")).rejects.toMatchObject({ status: 401 });
    window.removeEventListener("homlyo:auth-logout", onLogout);
  });
});

describe("temporary network failure", () => {
  it("keeps the session when the refresh request can't reach the server", async () => {
    await new Promise((r) => setTimeout(r, 0)); // let the previous refresh cycle reset
    window.localStorage.setItem(STORAGE_KEYS.access, "expired-access");
    window.localStorage.setItem(STORAGE_KEYS.refresh, "good-refresh");
    const onLogout = vi.fn();
    window.addEventListener("homlyo:auth-logout", onLogout);
    vi.stubGlobal("fetch", vi.fn((url) => {
      if (url.endsWith("/api/accounts/token/refresh/")) return Promise.reject(new TypeError("Failed to fetch"));
      return json(401, { detail: "expired" });
    }));

    await expect(apiGet("/api/accounts/me/")).rejects.toThrow(/unable to connect/i);
    expect(onLogout).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(STORAGE_KEYS.refresh)).toBe("good-refresh");
    window.removeEventListener("homlyo:auth-logout", onLogout);
  });

  it.each([429, 502, 503])("keeps the session when the refresh endpoint answers %i", async (code) => {
    await new Promise((r) => setTimeout(r, 0));
    window.localStorage.setItem(STORAGE_KEYS.access, "expired-access");
    window.localStorage.setItem(STORAGE_KEYS.refresh, "good-refresh");
    const onLogout = vi.fn();
    window.addEventListener("homlyo:auth-logout", onLogout);
    vi.stubGlobal("fetch", vi.fn((url) => {
      if (url.endsWith("/api/accounts/token/refresh/")) return json(code, { detail: "busy" });
      return json(401, { detail: "expired" });
    }));
    await expect(apiGet("/api/accounts/me/")).rejects.toThrow(/unable to connect/i);
    expect(onLogout).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(STORAGE_KEYS.refresh)).toBe("good-refresh");
    window.removeEventListener("homlyo:auth-logout", onLogout);
  });
});
