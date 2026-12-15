import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { applyPageMeta, titleForPage } from "./pageMeta";

vi.mock("../api/authApi", async (importOriginal) => ({
  ...(await importOriginal()),
  fetchMe: vi.fn(),
  getOtpChannels: vi.fn(() => Promise.resolve({ sms: true, whatsapp: true })),
}));
vi.mock("../components/pages/Home/Home", () => ({
  default: () => (
    <main id="main-content" tabIndex={-1}>
      HOME PAGE
    </main>
  ),
}));

import App from "../App";

const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute("content");

afterEach(() => {
  document.head.querySelectorAll('meta[name="robots"], link[rel="canonical"]').forEach((e) => e.remove());
  window.history.replaceState({}, "", "/");
});

describe("page titles and indexing", () => {
  it("names each page after its navigation label", () => {
    expect(titleForPage("home")).toBe("HOMLYO - Property in India, from anywhere");
    expect(titleForPage("saved-properties")).toBe("Saved properties · HOMLYO");
    expect(titleForPage("verification")).toBe("Property Verification · HOMLYO");
    expect(titleForPage("admin/enquiries")).toBe("Admin · Website enquiries · HOMLYO");
    expect(titleForPage("admin/chat")).toBe("Admin · Support chat · HOMLYO");
    expect(titleForPage("something-new")).toBe("HOMLYO");
  });

  it("lets public pages be indexed and keeps signed-in pages out", () => {
    applyPageMeta("home");
    expect(robots()).toBe("index, follow");
    applyPageMeta("dashboard");
    expect(robots()).toBe("noindex, nofollow");
    applyPageMeta("admin/users");
    expect(robots()).toBe("noindex, nofollow");
    expect(document.head.querySelectorAll('meta[name="robots"]')).toHaveLength(1);
  });

  it("never invents a canonical URL when the site URL is not configured", () => {
    applyPageMeta("home");
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
  });
});

describe("App shell accessibility", () => {
  it("sets the page title and offers a working skip link", async () => {
    window.scrollTo = () => {};
    render(<App />);
    expect(await screen.findByText("HOME PAGE")).toBeTruthy();
    await waitFor(() => expect(document.title).toBe("HOMLYO - Property in India, from anywhere"));

    const skip = screen.getByRole("link", { name: "Skip to main content" });
    // It is the first focusable element on the page.
    expect(document.body.querySelector("a, button, input, [tabindex]")).toBe(skip);
    fireEvent.click(skip);
    expect(document.activeElement?.id).toBe("main-content");
    // Moving focus must not change the route.
    expect(window.location.pathname).toBe("/");
  });
});
