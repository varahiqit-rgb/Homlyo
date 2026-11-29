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

const getProperties = vi.fn().mockResolvedValue([
  { id: 7, title: "Pending Plot", city: "Guntur", state: "AP", verification_status: "pending", is_verified: false, owner: { id: 2, name: "Demo" } },
]);
const getPropertyVerification = vi.fn();

vi.mock("../../../api/propertyApi", () => ({
  getProperties: (...a) => getProperties(...a),
  getPropertyVerification: (...a) => getPropertyVerification(...a),
  uploadPropertyDocument: vi.fn(),
  submitPropertyForVerification: vi.fn(),
  reviewPropertyDocument: vi.fn(),
  verifyProperty: vi.fn(),
}));
vi.mock("../../../api/notificationApi", () => ({
  getNotifications: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { id: 2, name: "Demo", email: "d@x.com", role: "user" }, logout: vi.fn() }),
}));

import Verification from "./Verification";

describe("Verification centre", () => {
  it("lists the user's properties grouped by their server verification state", async () => {
    render(<Verification navigateTo={vi.fn()} />);
    expect(await screen.findByText("Pending Plot")).toBeTruthy();
    // Grouped under a "Pending" section header, not "Verified".
    await waitFor(() => expect(screen.getByText(/pending \(1\)/i)).toBeTruthy());
    // The owner (non-admin) never sees the review queue toggle.
    expect(screen.queryByText(/review queue/i)).toBeNull();
  });
});
