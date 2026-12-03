import { render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

// Payments switched off on the server (PAYMENT_PROVIDER=disabled):
// plans stay browsable, but nothing that would start a payment is offered.

beforeAll(() => {
  window.scrollTo = () => {};
});

const mocks = vi.hoisted(() => ({
  config: { provider: "disabled", enabled: false, mode: "disabled", currency: "INR" },
}));

vi.mock("../../../api/paymentApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getPaymentConfig: vi.fn(async () => mocks.config),
}));
vi.mock("../../../api/membershipApi", () => ({
  getMembershipPlans: vi.fn(async () => [
    { id: 1, name: "Plus", price: 499, duration_months: 1, covers_marketplace: true },
  ]),
  getMyMembership: vi.fn(async () => null),
  createMembershipCheckout: vi.fn(),
  getMembershipCheckout: vi.fn(async () => ({
    checkout_id: "MEM-1", status: "created", amount: 499, plan: { name: "Plus" },
  })),
  initiateMembershipPayment: vi.fn(),
  payMembershipCheckout: vi.fn(),
  verifyMembershipPayment: vi.fn(),
}));
vi.mock("../../../api/orderApi", () => ({
  getSecurityPlans: vi.fn(async () => [
    { id: 7, name: "Standard", price: 1999, duration_months: 3, features: ["Patrols"] },
  ]),
  createSecurityOrder: vi.fn(),
}));
vi.mock("../../../api/propertyApi", () => ({ getProperties: vi.fn(async () => []) }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Demo", email: "d@x.com" } }),
}));
vi.mock("../../ui/AppShell", () => ({ default: ({ children }) => <div>{children}</div> }));

import Memberships from "../Memberships/Memberships";
import MembershipPayment from "../Memberships/MembershipPayment";
import SecurityPlans from "../SecurityPlans/SecurityPlans";
import { initiateMembershipPayment } from "../../../api/membershipApi";

beforeEach(() => {
  mocks.config = { provider: "disabled", enabled: false, mode: "disabled", currency: "INR" };
  vi.mocked(initiateMembershipPayment).mockClear();
});

describe("payments disabled", () => {
  it("memberships: plans are listed but checkout is disabled with a notice", async () => {
    render(<Memberships navigateTo={vi.fn()} />);
    expect(await screen.findByText("Plus")).toBeTruthy();
    const btn = await screen.findByRole("button", { name: /payments unavailable/i });
    expect(btn.disabled).toBe(true);
    expect(screen.getByText(/payments are temporarily unavailable/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /select plan/i })).toBeNull();
  });

  it("security plans: plans are listed but ordering is disabled with a notice", async () => {
    render(<SecurityPlans navigateTo={vi.fn()} />);
    expect(await screen.findByText("Standard")).toBeTruthy();
    const btn = await screen.findByRole("button", { name: /payments unavailable/i });
    expect(btn.disabled).toBe(true);
    expect(screen.getByText(/payments are temporarily unavailable/i)).toBeTruthy();
  });

  it("membership payment: no sandbox or gateway buttons, no initiate call", async () => {
    window.sessionStorage.setItem(
      "homlyo_pending_membership_checkout", JSON.stringify({ checkout_id: "MEM-1" })
    );
    render(<MembershipPayment navigateTo={vi.fn()} />);
    expect(
      await screen.findByRole("heading", { name: /payments are temporarily unavailable/i })
    ).toBeTruthy();
    expect(screen.queryByText(/simulate/i)).toBeNull();
    expect(screen.queryByText(/pay securely/i)).toBeNull();
    expect(initiateMembershipPayment).not.toHaveBeenCalled();
  });

  it("with payments enabled the plan buttons stay active", async () => {
    mocks.config = { provider: "mock", enabled: true, mode: "test", currency: "INR" };
    render(<Memberships navigateTo={vi.fn()} />);
    const btn = await screen.findByRole("button", { name: /select plan/i });
    await waitFor(() => expect(btn.disabled).toBe(false));
    expect(screen.queryByText(/payments are temporarily unavailable/i)).toBeNull();
  });
});
