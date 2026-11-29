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
