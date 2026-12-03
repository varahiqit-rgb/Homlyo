import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

beforeAll(() => {
  window.scrollTo = () => {};
});

const ORDER = {
  order_id: "SEC-PAY-1",
  plan_name: "Standard",
  amount: "1999.00",
  payment_status: "pending",
  property_id: null,
};

const mocks = vi.hoisted(() => ({
  config: { provider: "mock", mode: "test", currency: "INR" },
  session: { provider: "mock", mode: "test", provider_order_id: "mock_order_1" },
  initiatePayment: null,
}));

vi.mock("../../../api/paymentApi", async (importOriginal) => {
  const actual = await importOriginal();
  mocks.initiatePayment = vi.fn(async () => mocks.session);
  return {
    // Real helpers (arePaymentsDisabled, PAYMENTS_UNAVAILABLE_MESSAGE).
    ...actual,
    getPaymentOrder: vi.fn(async () => ORDER),
    initiatePayment: mocks.initiatePayment,
    sandboxPay: vi.fn(),
    cancelPayment: vi.fn(),
    verifyPayment: vi.fn(),
    getPaymentConfig: vi.fn(async () => mocks.config),
  };
});
vi.mock("../../../api/propertyApi", () => ({ getPropertyDetails: vi.fn() }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Demo", email: "d@x.com" } }),
}));

import Payment from "./Payment";

beforeEach(() => {
  window.sessionStorage.setItem("homlyo_payment_order", JSON.stringify({ order_id: "SEC-PAY-1" }));
  mocks.initiatePayment?.mockClear();
});

describe("Payment checkout mode", () => {
  it("shows the sandbox controls when the backend reports the mock provider", async () => {
    mocks.config = { provider: "mock", enabled: true, mode: "test" };
    mocks.session = { provider: "mock", mode: "test", provider_order_id: "mock_order_1" };
    render(<Payment navigateTo={vi.fn()} />);

    expect(await screen.findByText(/simulate success/i)).toBeTruthy();
    expect(screen.getByText(/sandbox \/ test mode/i)).toBeTruthy();
    expect(screen.queryByText(/pay securely/i)).toBeNull();
  });

  it("shows the gateway checkout (no simulate buttons) for Razorpay", async () => {
    mocks.config = { provider: "razorpay", enabled: true, mode: "test", key_id: "rzp_test_x" };
    mocks.session = {
      provider: "razorpay", mode: "test", provider_order_id: "order_1",
      amount_minor: 199900, currency: "INR", client_config: { key_id: "rzp_test_x" },
    };
    render(<Payment navigateTo={vi.fn()} />);

    expect(await screen.findByText(/pay securely/i)).toBeTruthy();
    expect(screen.getByText(/gateway test mode/i)).toBeTruthy();
    expect(screen.queryByText(/simulate success/i)).toBeNull();
  });

  it("hides every pay / sandbox button when the backend reports payments disabled", async () => {
    mocks.config = { provider: "disabled", enabled: false, mode: "disabled", currency: "INR" };
    render(<Payment navigateTo={vi.fn()} />);

    expect(
      await screen.findByRole("heading", { name: /payments are temporarily unavailable/i })
    ).toBeTruthy();
    expect(screen.queryByText(/simulate/i)).toBeNull();
    expect(screen.queryByText(/pay securely/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /^pay /i })).toBeNull();
    expect(screen.queryByText(/sandbox \/ test mode/i)).toBeNull();
    // No provider order is even attempted.
    expect(mocks.initiatePayment).not.toHaveBeenCalled();
  });
});
