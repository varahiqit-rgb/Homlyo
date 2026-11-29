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

vi.mock("../../../api/paymentApi", () => ({
  getMyPayments: vi.fn().mockResolvedValue([
    {
      id: 1,
      order_id: "SEC-ABC123",
      plan_name: "Premium",
      provider: "mock",
      mode: "test",
      amount: 4999,
      currency: "INR",
      status: "captured",
      created_at: "2026-02-01T10:00:00Z",
      captured_at: "2026-02-01T10:00:05Z",
    },
  ]),
}));
vi.mock("../../../api/notificationApi", () => ({
  getNotifications: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Demo", email: "d@x.com" }, logout: vi.fn() }),
}));

import Payments from "./Payments";

describe("Payments history", () => {
  it("renders the user's real transactions from the server", async () => {
    const navigateTo = vi.fn();
    render(<Payments navigateTo={navigateTo} />);

    expect(await screen.findByText("SEC-ABC123")).toBeTruthy();
    expect(screen.getByText(/premium/i)).toBeTruthy();
    // amount + method rendered from server data
    expect(screen.getByText(/mock . test/i)).toBeTruthy();
    // captured status appears (stat tile + row badge)
    await waitFor(() =>
      expect(screen.getAllByText(/captured/i).length).toBeGreaterThan(0)
    );
  });
});
