import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mutable auth state so a test can sign the visitor in or out mid-test.
const auth = { isAuthenticated: false, user: null, logout: vi.fn() };
vi.mock("../auth/AuthContext", () => ({ useAuth: () => auth }));

import SiteHeader from "./SiteHeader";
import { MEGA_MENU } from "./navigation";

const menuButton = () => screen.getByRole("button", { name: "Open menu" });
const openDrawer = () => {
  fireEvent.click(menuButton());
  return screen.getByRole("dialog", { name: "Site menu" });
};
const closed = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "Site menu" })).toBeNull());

beforeEach(() => {
  auth.isAuthenticated = false;
  auth.user = null;
  auth.logout = vi.fn().mockResolvedValue(undefined);
});
afterEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe("Mobile navigation drawer", () => {
  it("menu button exposes aria-expanded / aria-controls and opens the drawer outside the header", () => {
    render(<SiteHeader navigateTo={vi.fn()} />);
    const btn = menuButton();
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(btn.getAttribute("aria-controls")).toBe("site-drawer");

    const dialog = openDrawer();
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(dialog.id).toBe("site-drawer");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    // Regression: the drawer used to be a child of the sticky header, whose
    // backdrop-filter clipped it to the header bar and let links spill over
    // the page. It must be rendered outside the header.
    expect(document.querySelector("header").contains(dialog)).toBe(false);
    expect(dialog.closest(".st-drawer-layer").parentElement).toBe(document.body);
  });

  it("locks page scrolling and moves focus into the drawer while open", async () => {
    render(<SiteHeader navigateTo={vi.fn()} />);
    const dialog = openDrawer();
    expect(document.body.classList.contains("st-noscroll")).toBe(true);
    expect(document.documentElement.classList.contains("st-noscroll")).toBe(true);
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Close menu" }));

    fireEvent.click(within(dialog).getByRole("button", { name: "Close menu" }));
    await closed();
    expect(document.body.classList.contains("st-noscroll")).toBe(false);
    expect(document.documentElement.classList.contains("st-noscroll")).toBe(false);
    expect(document.activeElement).toBe(menuButton());
    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on an overlay click", async () => {
    render(<SiteHeader navigateTo={vi.fn()} />);
    openDrawer();
    fireEvent.click(screen.getByTestId("site-drawer-scrim"));
    await closed();
  });

  it("closes on Escape", async () => {
    render(<SiteHeader navigateTo={vi.fn()} />);
    openDrawer();
    fireEvent.keyDown(document, { key: "Escape" });
    await closed();
  });

  it("closes on browser back / forward", async () => {
    render(<SiteHeader navigateTo={vi.fn()} />);
    openDrawer();
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    await closed();
  });

  it("selecting a link navigates and closes the drawer at once", () => {
    const navigateTo = vi.fn();
    render(<SiteHeader navigateTo={navigateTo} />);
    const dialog = openDrawer();
    fireEvent.click(within(dialog).getByText("Apartments"));
    expect(navigateTo).toHaveBeenCalledWith("search?category=buy&property_type=apartment");
    expect(screen.queryByRole("dialog", { name: "Site menu" })).toBeNull();
    expect(document.body.classList.contains("st-noscroll")).toBe(false);
  });

  it("guests get Create account and Sign in inside the drawer", () => {
    const navigateTo = vi.fn();
    render(<SiteHeader navigateTo={navigateTo} />);
    let dialog = openDrawer();
    expect(within(dialog).queryByRole("button", { name: /sign out/i })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sign in" }));
    expect(navigateTo).toHaveBeenLastCalledWith("login");

    dialog = openDrawer();
    fireEvent.click(within(dialog).getByRole("button", { name: "Create a free account" }));
    expect(navigateTo).toHaveBeenLastCalledWith("register");
    expect(screen.queryByRole("dialog", { name: "Site menu" })).toBeNull();
  });

  it("signed-in users get their dashboard and Sign out; signing out closes the drawer", async () => {
    auth.isAuthenticated = true;
    auth.user = { name: "Olivia Owner", email: "o@example.test" };
    const navigateTo = vi.fn();
    render(<SiteHeader navigateTo={navigateTo} />);
    const dialog = openDrawer();
    expect(within(dialog).getByText("Signed in as Olivia")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Sign in" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /create a free account/i })).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "Sign out" }));
    expect(screen.queryByRole("dialog", { name: "Site menu" })).toBeNull();
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith("home"));
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  it("does not stay open after a sign-out elsewhere or a page change", async () => {
    auth.isAuthenticated = true;
    auth.user = { name: "Olivia Owner" };
    const { rerender } = render(<SiteHeader navigateTo={vi.fn()} active="buy" />);
    openDrawer();
    auth.isAuthenticated = false;
    auth.user = null;
    rerender(<SiteHeader navigateTo={vi.fn()} active="buy" />);
    expect(screen.queryByRole("dialog", { name: "Site menu" })).toBeNull();

    openDrawer();
    rerender(<SiteHeader navigateTo={vi.fn()} active="verify" />);
    expect(screen.queryByRole("dialog", { name: "Site menu" })).toBeNull();
    expect(document.body.classList.contains("st-noscroll")).toBe(false);
  });

  it("keeps Tab focus inside the drawer", () => {
    render(<SiteHeader navigateTo={vi.fn()} />);
    const dialog = openDrawer();
    const close = within(dialog).getByRole("button", { name: "Close menu" });
    const signIn = within(dialog).getByRole("button", { name: "Sign in" });
    // jsdom has no layout, so the trap's visibility filter needs a box.
    const rects = HTMLElement.prototype.getClientRects;
    HTMLElement.prototype.getClientRects = function () { return [{}]; };
    try {
      signIn.focus();
      fireEvent.keyDown(signIn, { key: "Tab" });
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(signIn);
      const first = within(dialog).getByRole("button", { name: "HOMLYO home" });
      first.focus();
      fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(signIn);
    } finally {
      HTMLElement.prototype.getClientRects = rects;
    }
    expect(close).toBeTruthy();
  });

  it("lists every main section with its links in the drawer", () => {
    render(<SiteHeader navigateTo={vi.fn()} />);
    const dialog = openDrawer();
    const sections = [...dialog.querySelectorAll("summary")].map((s) => s.textContent.trim());
    expect(sections).toEqual(MEGA_MENU.map((m) => m.label));
    const links = [...dialog.querySelectorAll(".st-acc__link")].map((l) => l.textContent.trim());
    expect(links).toEqual(["Why HOMLYO", "List a property"]);
  });
});
