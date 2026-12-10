import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

const api = vi.hoisted(() => ({ apiGet: vi.fn(), apiDelete: vi.fn() }));
vi.mock("../../../api/api", async (orig) => ({ ...(await orig()), ...api }));
vi.mock("../../../api/propertyApi", () => ({ getEnquiryCounts: vi.fn().mockResolvedValue({}) }));
vi.mock("../../../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Buyer", email: "b@example.com" }, logout: vi.fn() }),
}));

import SavedProperties from "./SavedProperties";

beforeAll(() => {
  window.scrollTo = () => {};
  window.matchMedia = window.matchMedia ||
    (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

beforeEach(() => {
  api.apiGet.mockReset().mockResolvedValue({
    count: 2,
    results: [
      { id: 1, property_id: 10, property: { id: 10, title: "Hill villa", purpose: "sale", price: "9000000", city: "Ooty", image: null } },
      { id: 2, property_id: 99, property: null },
    ],
  });
  api.apiDelete.mockReset().mockResolvedValue(null);
});

describe("Saved Properties", () => {
  it("shows the user's saved listings, newest first, paginated", async () => {
    render(<SavedProperties navigateTo={vi.fn()} />);
    expect(await screen.findByText("Hill villa")).toBeTruthy();
    expect(api.apiGet).toHaveBeenCalledWith("/api/dashboard/saved-properties/?page_size=12");
    expect(screen.getByText("Listing no longer available")).toBeTruthy();
  });

  it("removes a saved listing through the API", async () => {
    render(<SavedProperties navigateTo={vi.fn()} />);
    await screen.findByText("Hill villa");
    fireEvent.click(screen.getByRole("button", { name: "Remove from saved" }));
    await waitFor(() => expect(api.apiDelete).toHaveBeenCalledWith("/api/dashboard/saved-properties/1/"));
    expect(screen.queryByText("Hill villa")).toBeNull();
    expect(await screen.findByText("Removed from your saved properties.")).toBeTruthy();
  });

  it("restores the row if removal fails", async () => {
    api.apiDelete.mockRejectedValueOnce(new Error("nope"));
    render(<SavedProperties navigateTo={vi.fn()} />);
    await screen.findByText("Hill villa");
    fireEvent.click(screen.getByRole("button", { name: "Remove from saved" }));
    expect(await screen.findByText(/couldn't remove/i)).toBeTruthy();
    expect(screen.getByText("Hill villa")).toBeTruthy();
  });

  it("empty state", async () => {
    // AppShell also polls the chat badge through apiGet, so answer by URL.
    api.apiGet.mockImplementation(async (url) =>
      url.startsWith("/api/dashboard/saved-properties/") ? { count: 0, results: [] } : {}
    );
    render(<SavedProperties navigateTo={vi.fn()} />);
    expect(await screen.findByText("No saved properties")).toBeTruthy();
  });
});
