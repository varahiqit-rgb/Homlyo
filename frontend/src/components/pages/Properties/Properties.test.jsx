import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll } from "vitest";

const props = vi.hoisted(() => ({
  getProperties: vi.fn().mockResolvedValue({
    count: 1,
    next: null,
    results: [{
      id: 7, title: "Lake View Flat", price: "7500000.00", city: "Bengaluru", state: "Karnataka",
      locality: "Indiranagar", pincode: "560038", purpose: "sale", is_verified: false,
      image: null, image_sources: null,
    }],
  }),
  getPropertyLocations: vi.fn().mockResolvedValue({
    states: [{ code: "KA", name: "Karnataka", count: 1, cities: [{ name: "Bengaluru", count: 1 }] }],
  }),
}));
vi.mock("../../../api/propertyApi", () => props);
vi.mock("../../../api/api", async (orig) => ({
  ...(await orig()),
  apiGet: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Buyer", email: "b@example.co.uk" }, logout: vi.fn() }),
}));

import Properties from "./Properties";

beforeAll(() => {
  window.scrollTo = () => {};
  globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = window.matchMedia ||
    (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

describe("Properties - India location filters", () => {
  it("filters by state, city and PIN code through the API", async () => {
    render(<Properties navigateTo={vi.fn()} />);
    expect(await screen.findByText("Lake View Flat")).toBeTruthy();
    expect(screen.getByText("₹75,00,000")).toBeTruthy();
    expect(screen.getByText(/Indiranagar, Bengaluru, Karnataka 560038/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /location/i }));
    fireEvent.change(screen.getByLabelText("State / UT"), { target: { value: "Karnataka" } });
    await waitFor(() =>
      expect(props.getProperties).toHaveBeenLastCalledWith(expect.stringContaining("state=Karnataka"))
    );

    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Bengaluru" } });
    await waitFor(() =>
      expect(props.getProperties).toHaveBeenLastCalledWith(expect.stringContaining("city=Bengaluru"))
    );

    fireEvent.change(screen.getByLabelText("PIN code"), { target: { value: "56a0" } });
    await waitFor(() =>
      expect(props.getProperties).toHaveBeenLastCalledWith(expect.stringContaining("pincode=560"))
    );
  });
});

describe("Properties - search handed over from the Home Page hero", () => {
  it("starts with the hero query in the search box and sends it to the API once", async () => {
    window.sessionStorage.setItem(
      "homlyo_pending_property_search",
      JSON.stringify({ q: "Koramangala & HSR / 2BHK", at: Date.now() })
    );
    props.getProperties.mockClear();

    render(<Properties navigateTo={vi.fn()} />);

    expect(screen.getByRole("searchbox", { name: /search properties/i }).value).toBe(
      "Koramangala & HSR / 2BHK"
    );
    await waitFor(() => expect(props.getProperties).toHaveBeenCalled());
    // Special characters reach the server encoded, as plain text.
    const query = new URLSearchParams(props.getProperties.mock.calls.at(-1)[0]);
    expect(query.get("q")).toBe("Koramangala & HSR / 2BHK");
    // Used once: a later visit starts with an empty search.
    expect(window.sessionStorage.getItem("homlyo_pending_property_search")).toBeNull();
  });

  it("ignores an expired hero search", () => {
    window.sessionStorage.setItem(
      "homlyo_pending_property_search",
      JSON.stringify({ q: "Old search", at: Date.now() - 31 * 60 * 1000 })
    );
    render(<Properties navigateTo={vi.fn()} />);
    expect(screen.getByRole("searchbox", { name: /search properties/i }).value).toBe("");
  });
});
