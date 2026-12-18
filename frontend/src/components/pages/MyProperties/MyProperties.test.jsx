import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

const api = vi.hoisted(() => ({
  getProperties: vi.fn(),
  patchProperty: vi.fn(),
  deleteProperty: vi.fn(),
  getEnquiryCounts: vi.fn().mockResolvedValue({ received_new: 0 }),
}));
vi.mock("../../../api/propertyApi", () => api);
const svc = vi.hoisted(() => ({ getPropertyServices: vi.fn(), startAssessment: vi.fn() }));
vi.mock("../../../api/dashboardApi", () => ({
  getDashboardSummary: vi.fn().mockResolvedValue({
    properties: { total: 2 },
    listings: { by_status: { available: 1, sold: 1, rented: 0 } },
  }),
  getPropertyServices: (...a) => svc.getPropertyServices(...a),
}));
vi.mock("../../../api/securityApi", () => ({ startAssessment: (...a) => svc.startAssessment(...a) }));
vi.mock("../../../api/notificationApi", () => ({ getNotifications: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Owner", email: "o@example.com" }, logout: vi.fn() }),
}));

import MyProperties from "./MyProperties";

beforeAll(() => {
  window.scrollTo = () => {};
  window.matchMedia = window.matchMedia ||
    (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

const row = {
  id: 3, title: "Sea view flat", property_type: "apartment", property_type_display: "Apartment",
  purpose: "use", price: "4000000", city: "Mumbai", status: "available",
  verification_status: "approved", is_verified: true, created_at: "2026-11-01T00:00:00Z", image: null,
};

beforeEach(() => {
  api.getProperties.mockReset().mockResolvedValue({ count: 1, results: [row] });
  api.patchProperty.mockReset().mockResolvedValue({ ...row, status: "sold" });
  api.deleteProperty.mockReset().mockResolvedValue(null);
  svc.getPropertyServices.mockReset().mockResolvedValue({
    payments_enabled: false,
    properties: [{ id: 3, verification_status: "approved", assessment: null,
      protection: { active: false, awaiting_payment: false },
      can_request_verification: false, can_request_assessment: true }],
  });
  svc.startAssessment.mockReset().mockResolvedValue({ id: 1, status: "requested" });
});

describe("My Properties", () => {
  it("lists only my listings and their stats", async () => {
    render(<MyProperties navigateTo={vi.fn()} />);
    expect(await screen.findByText("Sea view flat")).toBeTruthy();
    expect(new URLSearchParams(api.getProperties.mock.calls[0][0]).get("mine")).toBe("1");
    expect(screen.getByLabelText("Listing summary").textContent).toContain("Total listings");
    // Legacy purpose shown neutrally
    expect(screen.getByText("Personal use")).toBeTruthy();
    expect(screen.getByText("Legally verified")).toBeTruthy();
  });

  it("marks a listing sold with a status-only PATCH", async () => {
    render(<MyProperties navigateTo={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("Availability of Sea view flat"), { target: { value: "sold" } });
    await waitFor(() => expect(api.patchProperty).toHaveBeenCalledWith(3, { status: "sold" }));
    expect(await screen.findByText(/is now marked sold/i)).toBeTruthy();
  });

  it("requests a security assessment only after confirmation", async () => {
    render(<MyProperties navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /request security assessment for sea view flat/i }));
    expect(svc.startAssessment).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Request assessment" }));
    await waitFor(() => expect(svc.startAssessment).toHaveBeenCalledWith(3));
    expect(await screen.findByText(/security assessment requested/i)).toBeTruthy();
  });

  it("shows real assessment status and links verification to the listing", async () => {
    svc.getPropertyServices.mockResolvedValue({ payments_enabled: false, properties: [{
      id: 3, assessment: { status: "scheduled", status_display: "Inspection Scheduled", open: true },
      protection: { active: false }, can_request_assessment: false }] });
    api.getProperties.mockResolvedValue({ count: 1, results: [{ ...row, verification_status: "not_requested", is_verified: false }] });
    const navigateTo = vi.fn();
    render(<MyProperties navigateTo={navigateTo} />);
    expect(await screen.findByText("Inspection scheduled")).toBeTruthy();
    // Verification is a separate opt-in service: no status badge until requested.
    expect(screen.queryByText(/verification not requested/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /request security assessment/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /request verification for sea view flat/i }));
    expect(navigateTo).toHaveBeenCalledWith("verification", 3);
  });

  it("deletes only after confirmation", async () => {
    render(<MyProperties navigateTo={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Sea view flat" }));
    expect(api.deleteProperty).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete listing" }));
    await waitFor(() => expect(api.deleteProperty).toHaveBeenCalledWith(3));
    expect(await screen.findByText(/was deleted/)).toBeTruthy();
  });

  it("opens the edit page with the listing id", async () => {
    const navigateTo = vi.fn();
    render(<MyProperties navigateTo={navigateTo} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Sea view flat" }));
    expect(navigateTo).toHaveBeenCalledWith("edit-property", 3);
  });

  it("shows the API's permission error instead of failing silently", async () => {
    api.patchProperty.mockRejectedValueOnce(Object.assign(new Error("You do not have permission."), { status: 403 }));
    render(<MyProperties navigateTo={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("Availability of Sea view flat"), { target: { value: "rented" } });
    expect(await screen.findByText("You do not have permission.")).toBeTruthy();
  });

  it("empty state for a user with no listings", async () => {
    api.getProperties.mockResolvedValueOnce({ count: 0, results: [] });
    render(<MyProperties navigateTo={vi.fn()} />);
    expect(await screen.findByText("You haven't listed a property yet")).toBeTruthy();
  });
});
