import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ user: null, isAuthenticated: false, bootstrapped: true }),
}));

import Visual from "./media/Visual";
import { STOCK_PHOTOS } from "./media/photos";
import { PhotoCreditsPage } from "./pages/InfoPages";

describe("Photo credits", () => {
  it("photos on the site carry no label or credit overlay", () => {
    const { container } = render(<Visual category="villas" seed={1} />);
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.textContent).toBe("");
    expect(container.querySelector("figcaption")).toBeNull();
  });

  it("credits every stock photo with author, source and licence links", () => {
    render(<PhotoCreditsPage navigateTo={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: "Photo credits" })).toBeTruthy();
    const items = document.querySelectorAll(".pc-item");
    expect(items.length).toBe(STOCK_PHOTOS.length);
    STOCK_PHOTOS.forEach((p, i) => {
      const item = within(items[i]);
      expect(item.getByRole("link", { name: p.author }).getAttribute("href")).toBe(p.source_url);
      expect(item.getByRole("link", { name: p.license }).getAttribute("href")).toBe(p.license_url);
    });
    expect(screen.getByText(/not listed properties/i)).toBeTruthy();
  });
});
