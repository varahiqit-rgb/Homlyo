import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.scrollTo = () => {};
  window.matchMedia =
    window.matchMedia ||
    (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

const SUMMARY = {
  properties: { total: 4, approved: 2, pending: 1, in_review: 0, rejected: 1 },
  verification: { submitted: 4, documents_received: 2, in_verification: 0, approved: 2, rejected: 1, latest: null },
  secure_property: { protected: 1, assessment_pending: 1, payment_pending: 1, active_protection: 1 },
  membership: {
    free_limit: 5, free_used: 4, free_remaining: 1, can_post_property: true,
    has_marketplace_membership: false,
  },
  listings: {
    by_purpose: { sale: 2, rent: 1, lease: 1, use: 0 },
    by_status: { available: 3, sold: 1, rented: 0 },
  },
  enquiries: { received: 5, received_new: 2, sent: 1 },
  saved: { total: 7 },
  recent_activity: [
    { type: "enquiry_received", title: "Villa One", detail: "Enquiry from Asha", at: "2026-12-03T10:00:00Z", property_id: 1, enquiry_id: 9 },
    { type: "property_saved", title: "Garden Plot", detail: "Saved to your shortlist", at: "2026-12-02T10:00:00Z", property_id: 3 },
    { type: "listing_created", title: "Villa One", detail: "Listed for sale", at: "2026-12-01T10:00:00Z", property_id: 1 },
  ],
};

const api = vi.hoisted(() => ({
  getDashboardSummary: vi.fn(),
  getProperties: vi.fn(),
  getPropertyCategories: vi.fn(),
}));
vi.mock("../../../api/dashboardApi", () => ({
  getDashboardSummary: api.getDashboardSummary,
  getPropertyServices: vi.fn().mockResolvedValue({
    payments_enabled: false,
    properties: [{ id: 1, title: "Villa One", verification_status: "not_requested",
      verification_display: "Not requested", assessment: { status: "scheduled", status_display: "Inspection Scheduled" },
      protection: { active: false, awaiting_payment: false },
      can_request_verification: true, can_request_assessment: false }],
  }),
}));
vi.mock("../../../api/propertyApi", () => ({
  getProperties: api.getProperties,
  getPropertyCategories: api.getPropertyCategories,
  getEnquiryCounts: vi.fn().mockResolvedValue({ received: 5, received_new: 2, sent: 1 }),
}));
vi.mock("../../../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../api/api", () => ({ apiGet: vi.fn().mockResolvedValue([]), API_BASE_URL: "http://x" }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 2, name: "Demo User", email: "d@x.com", role: "user", is_verified: true },
    logout: vi.fn(),
  }),
}));

import Dashboard from "./Dashboard";

beforeEach(() => {
  api.getDashboardSummary.mockReset().mockResolvedValue(SUMMARY);
  api.getProperties.mockReset().mockResolvedValue({
    count: 1,
    results: [{ id: 1, title: "Villa One", city: "Pune", state: "Maharashtra", price: 5000000,
      purpose: "sale", property_type: "villa", is_verified: true, is_owner: true, image: null }],
  });
  api.getPropertyCategories.mockReset().mockResolvedValue([
    { key: "buy", label: "Buy", count: 12 },
    { key: "lease", label: "Lease", count: 3 },
  ]);
});

describe("Dashboard overview", () => {
  it("shows the user's real numbers from the summary endpoint", async () => {
    render(<Dashboard navigateTo={vi.fn()} />);
    expect(await screen.findByText(/welcome back, demo/i)).toBeTruthy();
    const stats = screen.getByLabelText("Overview");
    expect(within(stats).getByText("4")).toBeTruthy(); // my listings
    expect(within(stats).getByText("3")).toBeTruthy(); // available
    expect(within(stats).getByText("2")).toBeTruthy(); // new enquiries
    expect(within(stats).getByText(/5 received/)).toBeTruthy();
    expect(within(stats).getByText("7")).toBeTruthy(); // saved
    expect(screen.getByText(/1 sold · 0 rented or leased · 4\/5 free listings used/)).toBeTruthy();
    expect(api.getProperties).toHaveBeenCalledWith("mine=1&page_size=4");
  });

  it("lists recent activity and opens the right page", async () => {
    const navigateTo = vi.fn();
    render(<Dashboard navigateTo={navigateTo} />);
    const row = await screen.findByRole("button", { name: /villa one.*enquiry from asha/i });
    fireEvent.click(row);
    expect(navigateTo).toHaveBeenCalledWith("enquiries", undefined);
    fireEvent.click(screen.getByRole("button", { name: /garden plot.*saved to your shortlist/i }));
    expect(navigateTo).toHaveBeenCalledWith("property-details", 3);
  });

  it("links every marketplace category with live counts", async () => {
    const navigateTo = vi.fn();
    render(<Dashboard navigateTo={navigateTo} />);
    expect(await screen.findByRole("button", { name: /^gated communities/i })).toBeTruthy();
    // Lease is no longer a category of its own (its listings appear under Rent).
    expect(screen.queryByRole("button", { name: /^lease/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^rent/i }));
    expect(navigateTo).toHaveBeenCalledWith("marketplace?category=rent");
    expect(screen.getByRole("button", { name: /^gated communities$/i })).toBeTruthy();
  });

  it("keeps the three services visible as separate cards", async () => {
    render(<Dashboard navigateTo={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "Your services" })).toBeTruthy();
    expect(screen.getByText(/2 verified · 0 in review · 1 need attention/)).toBeTruthy();
    expect(screen.getByText(/1 protected · 1 assessment pending · 1 payment\s+pending/)).toBeTruthy();
  });

  it("shows each listing's real service statuses with request-later actions", async () => {
    const navigateTo = vi.fn();
    render(<Dashboard navigateTo={navigateTo} />);
    const list = await screen.findByLabelText("Services by listing");
    // Not requested = no verification badge (it's an opt-in service), only the action.
    expect(list.textContent).not.toContain("Not requested");
    expect(list.textContent).toContain("Inspection scheduled");
    fireEvent.click(screen.getByRole("button", { name: "Request verification" }));
    expect(navigateTo).toHaveBeenCalledWith("verification", 1);
    expect(screen.getByText(/can't be bought while online payments are switched off/i)).toBeTruthy();
  });

  it("shows empty states for a brand-new user (no invented data)", async () => {
    api.getDashboardSummary.mockResolvedValue({
      ...SUMMARY,
      properties: { total: 0, approved: 0, pending: 0, in_review: 0, rejected: 0 },
      listings: { by_purpose: { sale: 0, rent: 0, lease: 0, use: 0 }, by_status: { available: 0, sold: 0, rented: 0 } },
      enquiries: { received: 0, received_new: 0, sent: 0 },
      saved: { total: 0 },
      recent_activity: [],
    });
    api.getProperties.mockResolvedValue({ count: 0, results: [] });
    render(<Dashboard navigateTo={vi.fn()} />);
    expect(await screen.findByText("No activity yet")).toBeTruthy();
    expect(screen.getByText("No listings yet")).toBeTruthy();
    expect(await screen.findByText("You haven't listed a property yet")).toBeTruthy();
  });

  it("shows an error state with retry when the summary fails", async () => {
    api.getDashboardSummary.mockRejectedValueOnce(new Error("Summary unavailable"));
    render(<Dashboard navigateTo={vi.fn()} />);
    expect(await screen.findByText("Summary unavailable")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    await waitFor(() => expect(screen.getByText(/welcome back/i)).toBeTruthy());
    expect(await screen.findByLabelText("Overview")).toBeTruthy();
  });
});
