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
