import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

const api = vi.hoisted(() => ({
  getProperties: vi.fn(),
  getPropertyLocations: vi.fn().mockResolvedValue({ states: [] }),
  getPropertyCategories: vi.fn().mockResolvedValue([]),
  getEnquiryCounts: vi.fn().mockResolvedValue({ received_new: 0 }),
}));
vi.mock("../../../api/propertyApi", () => api);
vi.mock("../../../api/api", async (orig) => ({ ...(await orig()), apiGet: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Buyer", email: "b@example.com" }, logout: vi.fn() }),
}));

import Marketplace from "./Marketplace";

beforeAll(() => {
  window.scrollTo = () => {};
  window.matchMedia = window.matchMedia ||
    (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/marketplace");
  api.getProperties.mockReset().mockResolvedValue({
    count: 1, results: [{ id: 1, title: "Office floor", purpose: "lease", property_type: "office",
      price: "150000", city: "Pune", image: null }],
  });
});

const lastQuery = () => new URLSearchParams(api.getProperties.mock.calls.at(-1)[0]);

describe("Dashboard Marketplace", () => {
  it("has Buy and one Rent / Lease tab (no In Use); lease listings stay labelled", async () => {
    render(<Marketplace navigateTo={vi.fn()} />);
    await screen.findByText("Office floor");
    const group = screen.getByRole("group", { name: /listing purpose/i });
    const labels = within(group).getAllByRole("button").map((b) => b.textContent);
    expect(labels).toEqual(["All", "Buy", "Rent / Lease", "Commercial", "Plots & lands", "New projects", "Gated communities"]);
    expect(screen.queryByText(/in use/i)).toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "Rent / Lease" }));
    await waitFor(() => expect(lastQuery().get("category")).toBe("rent"));
    // Lease listings are labelled as such on the card
    expect(screen.getByText("For lease")).toBeTruthy();
  });

  it("ignores filters it doesn't show (no invisible filtering)", async () => {
    window.history.replaceState(null, "", "/marketplace?category=rent&min_price=900000&min_bedrooms=3");
    render(<Marketplace navigateTo={vi.fn()} />);
    await waitFor(() => expect(lastQuery().get("category")).toBe("rent"));
    expect(lastQuery().get("min_price")).toBeNull();
    expect(lastQuery().get("min_bedrooms")).toBeNull();
  });

  it("sorts and searches on the server and hands the selection to the Finder", async () => {
    const navigateTo = vi.fn();
    render(<Marketplace navigateTo={navigateTo} />);
    await screen.findByText("Office floor");
    fireEvent.change(screen.getByLabelText("Sort listings"), { target: { value: "price_asc" } });
    fireEvent.change(screen.getByRole("searchbox", { name: /search the marketplace/i }), { target: { value: "pune" } });
    await waitFor(() => expect(lastQuery().get("q")).toBe("pune"));
    expect(lastQuery().get("ordering")).toBe("price_asc");
    fireEvent.click(screen.getByRole("button", { name: /more filters/i }));
    expect(navigateTo).toHaveBeenCalledWith("properties?q=pune&ordering=price_asc");
  });
});
