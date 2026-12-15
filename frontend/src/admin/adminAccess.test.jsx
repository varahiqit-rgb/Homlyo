import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ---- tracking whether the admin bundle is ever requested --------------
const state = vi.hoisted(() => ({ adminBundleLoaded: 0 }));

vi.mock("./AdminApp", () => {
  state.adminBundleLoaded += 1;
  return { default: ({ page }) => <div>ADMIN APP {page}</div> };
});

// ---- auth layer mocks (same approach as auth/auth.test.jsx) ------------
vi.mock("../api/authApi", async (importOriginal) => ({
  ...(await importOriginal()),
  fetchMe: vi.fn(),
  loginUser: vi.fn(),
  logoutUser: vi.fn(),
  getStoredUser: () => ({ name: "", email: "", role: "user" }),
}));

// The signed-in app polls chat unread counts and incoming calls. Unmocked,
// those requests went to the real API with this file's fake token, and a
// late 401 from one test signed the *next* test out (flaky failures).
vi.mock("../api/chatApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getChatUnread: vi.fn(() => Promise.resolve({ unread: 0 })),
  getIncomingCalls: vi.fn(() => Promise.resolve([])),
}));

// Keep heavy user pages out of these routing tests.
vi.mock("../components/pages/Dashboard/Dashboard", () => ({
  default: () => <div>USER DASHBOARD</div>,
}));
vi.mock("../components/pages/Home/Home", () => ({ default: () => <div>HOME PAGE</div> }));

import App from "../App";
import { AuthProvider } from "../auth/AuthContext";
import RequireAdmin from "../components/common/RequireAdmin";
import { fetchMe } from "../api/authApi";
import { canAccessAdminPanel } from "../utils/auth";

const NORMAL_USER = {
  id: 2, name: "Uma", email: "u@example.com", role: "user", is_verified: true,
  capabilities: { admin: false }, can_access_admin_panel: false,
};
// Django is_staff without role=admin: "admin" capability true, panel flag false.
const STAFF_ONLY = { ...NORMAL_USER, id: 3, capabilities: { admin: true }, can_access_admin_panel: false };
const ADMIN = {
  id: 1, name: "Ada", email: "a@example.com", role: "admin", is_verified: true,
  capabilities: { admin: true }, can_access_admin_panel: true,
};

const openUrl = (path) => window.history.replaceState({}, "", path);

beforeEach(() => {
  vi.clearAllMocks();
  state.adminBundleLoaded = 0;
  window.localStorage.clear();
  window.sessionStorage.clear();
  openUrl("/");
});

describe("canAccessAdminPanel", () => {
  it("trusts only the server capability, never the role string", () => {
    expect(canAccessAdminPanel(ADMIN)).toBe(true);
    expect(canAccessAdminPanel(NORMAL_USER)).toBe(false);
    expect(canAccessAdminPanel(STAFF_ONLY)).toBe(false);
    expect(canAccessAdminPanel({ role: "admin" })).toBe(false);
    expect(canAccessAdminPanel({ can_access_admin_panel: "true" })).toBe(false);
    expect(canAccessAdminPanel({ capabilities: { admin: true } })).toBe(false);
    expect(canAccessAdminPanel(null)).toBe(false);
  });
});

describe("RequireAdmin guard", () => {
  const Guarded = ({ navigateTo }) => (
    <AuthProvider>
      <RequireAdmin navigateTo={navigateTo} page="admin/users">
        <div>ADMIN CONTENT</div>
      </RequireAdmin>
    </AuthProvider>
  );

  it("sends a signed-out visitor to login and remembers the admin page", async () => {
    const navigateTo = vi.fn();
    render(<Guarded navigateTo={navigateTo} />);
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("login"));
    expect(window.sessionStorage.getItem("homlyo_admin_redirect")).toBe("admin/users");
    expect(screen.queryByText("ADMIN CONTENT")).toBeNull();
  });

  it("sends a normal user and a staff-only user back to the dashboard", async () => {
    for (const who of [NORMAL_USER, STAFF_ONLY]) {
      window.localStorage.setItem("access_token", "valid");
      fetchMe.mockResolvedValueOnce(who);
      const navigateTo = vi.fn();
      const { unmount } = render(<Guarded navigateTo={navigateTo} />);
      await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("dashboard"));
      expect(screen.queryByText("ADMIN CONTENT")).toBeNull();
      unmount();
    }
  });

  it("ignores a forged admin role in localStorage", async () => {
    window.localStorage.setItem("access_token", "valid");
    window.localStorage.setItem("user_role", "admin");
    fetchMe.mockResolvedValueOnce(NORMAL_USER);
    const navigateTo = vi.fn();
    render(<Guarded navigateTo={navigateTo} />);
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("dashboard"));
    expect(screen.queryByText("ADMIN CONTENT")).toBeNull();
  });

  it("treats an invalid or expired session as signed out", async () => {
    window.localStorage.setItem("access_token", "expired");
    fetchMe.mockRejectedValueOnce(Object.assign(new Error("401"), { status: 401 }));
    const navigateTo = vi.fn();
    render(<Guarded navigateTo={navigateTo} />);
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("login"));
    expect(screen.queryByText("ADMIN CONTENT")).toBeNull();
  });

  it("renders for a verified admin", async () => {
    window.localStorage.setItem("access_token", "valid");
    fetchMe.mockResolvedValueOnce(ADMIN);
    const navigateTo = vi.fn();
    render(<Guarded navigateTo={navigateTo} />);
    expect(await screen.findByText("ADMIN CONTENT")).toBeTruthy();
    expect(navigateTo).not.toHaveBeenCalled();
  });
});

describe("direct /admin/... URL access through the app router", () => {
  it("a normal user typing /admin/users lands on the dashboard without loading the admin bundle", async () => {
    openUrl("/admin/users");
    window.localStorage.setItem("access_token", "valid");
    window.localStorage.setItem("user_role", "admin"); // tampered, must be ignored
    fetchMe.mockResolvedValueOnce(NORMAL_USER);
    render(<App />);
    expect(await screen.findByText("USER DASHBOARD")).toBeTruthy();
    expect(window.location.pathname).toBe("/dashboard");
    expect(screen.queryByText(/ADMIN APP/)).toBeNull();
    expect(state.adminBundleLoaded).toBe(0);
  });

  it("a signed-out visitor is sent to login without loading the admin bundle", async () => {
    openUrl("/admin/payments");
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(window.sessionStorage.getItem("homlyo_admin_redirect")).toBe("admin/payments");
    expect(state.adminBundleLoaded).toBe(0);
  });

  it("an expired session on /admin/... goes to login without the admin bundle", async () => {
    openUrl("/admin/reports");
    window.localStorage.setItem("access_token", "expired");
    fetchMe.mockRejectedValueOnce(Object.assign(new Error("401"), { status: 401 }));
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(state.adminBundleLoaded).toBe(0);
  });

  it("an admin gets the requested admin page and the URL is kept", async () => {
    openUrl("/admin/users");
    window.localStorage.setItem("access_token", "valid");
    fetchMe.mockResolvedValueOnce(ADMIN);
    render(<App />);
    expect(await screen.findByText("ADMIN APP admin/users")).toBeTruthy();
    expect(window.location.pathname).toBe("/admin/users");
    expect(state.adminBundleLoaded).toBe(1);
  });

  it("unknown admin sections fall back to the admin overview", async () => {
    openUrl("/admin/does-not-exist");
    window.localStorage.setItem("access_token", "valid");
    fetchMe.mockResolvedValueOnce(ADMIN);
    render(<App />);
    expect(await screen.findByText("ADMIN APP admin/dashboard")).toBeTruthy();
    expect(window.location.pathname).toBe("/admin/dashboard");
  });

  it("existing user routes are unchanged", async () => {
    openUrl("/dashboard");
    window.localStorage.setItem("access_token", "valid");
    fetchMe.mockResolvedValueOnce(NORMAL_USER);
    render(<App />);
    expect(await screen.findByText("USER DASHBOARD")).toBeTruthy();
    expect(state.adminBundleLoaded).toBe(0);
  });
});
