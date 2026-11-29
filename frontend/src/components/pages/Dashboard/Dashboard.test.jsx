import { render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll } from "vitest";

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

// The dashboard pulls the three module blocks from /api/dashboard/summary/.
vi.mock("../../../api/dashboardApi", () => ({
  getDashboardSummary: vi.fn().mockResolvedValue({
    properties: { total: 4, approved: 2, pending: 1, in_review: 0, rejected: 1 },
    verification: {
      submitted: 4,
      documents_received: 2,
      in_verification: 0,
      approved: 2,
      rejected: 1,
      latest: {
        property_id: 1,
        title: "Villa One",
        verification_status: "in_review",
        timeline: [
          { key: "submitted", label: "Verification Requested", state: "completed" },
          { key: "documents_received", label: "Documents Received", state: "completed" },
          { key: "in_review", label: "Under Review by Legal Team", state: "completed" },
          { key: "admin_review", label: "Finalizing Legal Review", state: "current" },
          { key: "decision", label: "Legal Verification Completed", state: "pending" },
        ],
      },
    },
    secure_property: {
      protected: 1,
      assessment_pending: 1,
      payment_pending: 1,
      active_protection: 1,
    },
    membership: {
      free_limit: 5,
      free_used: 4,
      free_remaining: 1,
      can_post_property: true,
      has_marketplace_membership: false,
      has_verification_membership: false,
      has_protection_membership: false,
    },
  }),
}));
vi.mock("../../../api/propertyApi", () => ({
  getProperties: vi.fn().mockResolvedValue([
    { id: 1, title: "Villa One", city: "Pune", state: "MH", price: 5000000, is_verified: true, verification_status: "approved", image: null },
  ]),
}));
vi.mock("../../../api/orderApi", () => ({
  getMyOrders: vi.fn().mockResolvedValue([
    { order_id: "SEC-1", plan_name: "Premium", amount: 4999, status: "active", payment_status: "paid", created_at: "2026-01-01" },
  ]),
}));
vi.mock("../../../api/notificationApi", () => ({
  getNotifications: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../api/api", () => ({
  apiGet: vi.fn().mockResolvedValue([]),
  API_BASE_URL: "http://x",
}));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 2, name: "Demo User", email: "d@x.com", role: "user", is_verified: true },
    logout: vi.fn(),
  }),
}));

import Dashboard from "./Dashboard";

describe("Dashboard", () => {
  it("shows the three separate module sections from real summary data", async () => {
    const navigateTo = vi.fn();
    render(<Dashboard navigateTo={navigateTo} />);

    expect(await screen.findByText(/welcome back, demo/i)).toBeTruthy();

    // The three services are rendered as distinct sections, plus Memberships.
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Property Marketplace" })).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Property Verification" })).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Property Protection" })).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Memberships" })).toBeTruthy();
    });

    // Property Protection block reflects the summary numbers, not fake data.
    expect(screen.getByText(/protected properties/i)).toBeTruthy();
    expect(screen.getByText(/payment pending/i)).toBeTruthy();

    // Latest verification timeline is rendered with legal-team wording.
    expect(screen.getByText(/under review by legal team/i)).toBeTruthy();

    // Free-listing usage from the membership block, not a client-side count.
    expect(screen.getByText("4/5")).toBeTruthy();

    // recent order row from the mocked orders endpoint
    await waitFor(() => expect(screen.getByText("SEC-1")).toBeTruthy());
  });
});
