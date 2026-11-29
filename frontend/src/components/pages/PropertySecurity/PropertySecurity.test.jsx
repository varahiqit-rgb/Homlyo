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

vi.mock("../../../api/securityApi", () => ({
  getEligibleProperties: vi.fn().mockResolvedValue([
    { id: 1, title: "Protected Villa", city: "Pune", state: "MH", eligible: true, has_active_security: true },
    { id: 2, title: "Bare Plot", city: "Guntur", state: "AP", eligible: true, has_active_security: false },
  ]),
  getAssessments: vi.fn().mockResolvedValue([]),
  startAssessment: vi.fn(),
  getMySecurity: vi.fn().mockResolvedValue([
    { id: 9, property_id: 1, plan_name: "Premium", status: "active", start_date: "2026-09-01", end_date: "2027-08-31", security_code: "HOM-SEC-1" },
  ]),
  getSecurityPlans: vi.fn().mockResolvedValue([
    { id: 1, name: "Basic", price: 999, duration_months: 1, features: ["24/7 Security Monitoring"] },
  ]),
}));
vi.mock("../../../api/orderApi", () => ({
  getMyOrders: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../api/notificationApi", () => ({
  getNotifications: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { id: 2, name: "Demo", email: "d@x.com", role: "user" }, logout: vi.fn() }),
}));

import PropertySecurity from "./PropertySecurity";

describe("Property Protection module", () => {
  it("shows protection active for a secured property and the assessment CTA for an unprotected one", async () => {
    render(<PropertySecurity navigateTo={vi.fn()} />);

    expect(await screen.findByText("Protected Villa")).toBeTruthy();
    expect(screen.getByText("Bare Plot")).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText(/protection active/i)).toBeTruthy();
      expect(screen.getByText(/start security assessment/i)).toBeTruthy();
    });

    // Coverage window is rendered from the server dates, not invented.
    expect(screen.getByText(/coverage/i)).toBeTruthy();
    expect(screen.getByText(/2026.*2027|2027/)).toBeTruthy();
    expect(screen.getByText("HOM-SEC-1")).toBeTruthy();
  });
});
