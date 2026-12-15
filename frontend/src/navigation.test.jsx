import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// HOMLYO-2 Phase 2: Home <-> Dashboard navigation for signed-in users.
// Same auth-layer mocking approach as admin/adminAccess.test.jsx.

vi.mock("./api/authApi", async (importOriginal) => ({
  ...(await importOriginal()),
  fetchMe: vi.fn(),
  loginUser: vi.fn(),
  logoutUser: vi.fn(),
  getStoredUser: () => ({ name: "", email: "", role: "user" }),
}));
vi.mock("./api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
// Live Chat badge / widget poll the API: keep the test off the network (a
// running local backend would answer 401 for the fake token and sign out).
vi.mock("./api/chatApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getChatUnread: vi.fn().mockResolvedValue({ conversations: 0, messages: 0, open: 0 }),
  listConversations: vi.fn().mockResolvedValue({ count: 0, results: [] }),
}));

// Lightweight stand-ins that use the real navigateTo the App passes down.
vi.mock("./components/pages/Home/Home", () => ({
  default: ({ navigateTo }) => (
    <div>
      HOME PAGE
      <button type="button" onClick={() => navigateTo("dashboard")}>to dashboard</button>
    </div>
  ),
}));
vi.mock("./components/pages/Dashboard/Dashboard", () => ({
  default: ({ navigateTo }) => (
    <div>
      USER DASHBOARD
      <button type="button" onClick={() => navigateTo("home")}>to home</button>
      <button type="button" onClick={() => navigateTo("properties?category=lease&min_price=50000")}>
        to finder
      </button>
    </div>
  ),
}));
vi.mock("./components/pages/Properties/Properties", () => ({
  default: () => <div>PROPERTY FINDER {window.location.search}</div>,
}));

import App from "./App";
import AppShell from "./components/ui/AppShell";
import { AuthProvider } from "./auth/AuthContext";
import { fetchMe } from "./api/authApi";

const USER = {
  id: 2, name: "Uma", email: "u@example.com", role: "user", is_verified: true,
  capabilities: { admin: false }, can_access_admin_panel: false,
};

const openUrl = (path) => window.history.replaceState({}, "", path);
const signedIn = () => {
  window.localStorage.setItem("access_token", "valid");
  fetchMe.mockResolvedValue(USER);
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.scrollTo = () => {};
  openUrl("/");
});

describe("App navigation (HOMLYO-2)", () => {
  it("a signed-in user opening / stays on the public homepage", async () => {
    signedIn();
    render(<App />);
    expect(await screen.findByText("HOME PAGE")).toBeTruthy();
    // Give the session-sync effect a chance to (wrongly) redirect.
    await waitFor(() => expect(fetchMe).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("HOME PAGE")).toBeTruthy();
    expect(screen.queryByText("USER DASHBOARD")).toBeNull();
    expect(window.location.pathname).toBe("/");
  });

  it("goes Home -> Dashboard -> Home for a signed-in user", async () => {
    signedIn();
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "to dashboard" }));
    expect(await screen.findByText("USER DASHBOARD")).toBeTruthy();
    expect(window.location.pathname).toBe("/dashboard");
    fireEvent.click(screen.getByRole("button", { name: "to home" }));
    expect(await screen.findByText("HOME PAGE")).toBeTruthy();
    expect(window.location.pathname).toBe("/");
  });

  it("a signed-in user on /login or /register is still sent to the dashboard", async () => {
    signedIn();
    openUrl("/login");
    render(<App />);
    expect(await screen.findByText("USER DASHBOARD")).toBeTruthy();
    expect(window.location.pathname).toBe("/dashboard");
  });

  it("navigateTo keeps a query in the URL for the Finder (Phase 3)", async () => {
    signedIn();
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "to dashboard" }));
    fireEvent.click(await screen.findByRole("button", { name: "to finder" }));
    expect(await screen.findByText(/PROPERTY FINDER/)).toBeTruthy();
    expect(window.location.pathname).toBe("/properties");
    expect(window.location.search).toBe("?category=lease&min_price=50000");
  });

  it("a signed-out visitor's Finder link survives sign-in (Phase 3)", async () => {
    openUrl("/properties?category=plots&max_area=2000");
    render(<App />);
    expect(await screen.findByText("HOME PAGE")).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    const stash = JSON.parse(window.sessionStorage.getItem("homlyo_pending_property_search"));
    expect(stash.category).toBe("plots");
    expect(stash.params).toBe("max_area=2000");
    expect(window.sessionStorage.getItem("homlyo_redirect_after_login")).toBe("properties");
  });

  it("a signed-out visitor on /dashboard is still sent to the homepage", async () => {
    openUrl("/dashboard");
    render(<App />);
    expect(await screen.findByText("HOME PAGE")).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
  });
});

describe("AppShell sidebar", () => {
  it("has a Home link back to the public homepage", async () => {
    signedIn();
    const navigateTo = vi.fn();
    render(
      <AuthProvider>
        <AppShell active="dashboard" navigateTo={navigateTo} title="Dashboard">
          <p>content</p>
        </AppShell>
      </AuthProvider>,
    );
    const homes = await screen.findAllByRole("button", { name: /^home$/i });
    fireEvent.click(homes[0]);
    expect(navigateTo).toHaveBeenCalledWith("home");
    // Home is listed before the dashboard Overview.
    const nav = homes[0].closest("nav") || document.body;
    const labels = within(nav).getAllByRole("button").map((b) => b.textContent.trim());
    expect(labels.indexOf("Home")).toBeLessThan(labels.findIndex((l) => l.startsWith("Overview")));
  });

  it("small-screen drawer: aria state, scroll lock, focus and Esc", async () => {
    signedIn();
    render(
      <AuthProvider>
        <AppShell active="dashboard" navigateTo={vi.fn()} title="Dashboard">
          <p>content</p>
        </AppShell>
      </AuthProvider>,
    );
    const menu = await screen.findByRole("button", { name: "Open menu" });
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    expect(menu.getAttribute("aria-controls")).toBe("app-sidebar");
    expect(document.getElementById("app-sidebar")).not.toBeNull();

    fireEvent.click(menu);
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(document.documentElement.classList.contains("ap-noscroll")).toBe(true);
    expect(document.activeElement.getAttribute("aria-label")).toBe("Close menu");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    expect(document.documentElement.classList.contains("ap-noscroll")).toBe(false);
  });
});

describe("Signed-out visitors and unknown links", () => {
  it("a link to a members-only page remembers it for after sign-in", async () => {
    openUrl("/add-property");
    render(<App />);
    expect(await screen.findByText("HOME PAGE")).toBeTruthy();
    expect(window.sessionStorage.getItem("homlyo_redirect_after_login")).toBe("add-property");
  });

  it("clicking a members-only link while signed out opens sign in, not the homepage", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "to dashboard" }));
    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    expect(window.sessionStorage.getItem("homlyo_redirect_after_login")).toBe("dashboard");
  });

  it("an unknown address shows Page not found and keeps the URL", async () => {
    openUrl("/this-page-does-not-exist");
    render(<App />);
    expect(await screen.findByText("We couldn’t find that page")).toBeTruthy();
    expect(window.location.pathname).toBe("/this-page-does-not-exist");
    expect(screen.getAllByRole("link", { name: /call homlyo/i })[0].getAttribute("href")).toBe("tel:+918328143084");
  });

  it("a deep link with a nested unknown segment is not treated as a known page", async () => {
    openUrl("/foo/login");
    render(<App />);
    expect(await screen.findByText("We couldn’t find that page")).toBeTruthy();
  });

  it("only the reset page (or the site root) reads ?token=", async () => {
    openUrl("/support?token=abc");
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe("/support"));
  });
});
