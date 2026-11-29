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
}));

vi.mock("../../../api/paymentApi", () => ({
  getPaymentOrder: vi.fn(async () => ORDER),
  initiatePayment: vi.fn(async () => mocks.session),
  sandboxPay: vi.fn(),
  cancelPayment: vi.fn(),
  verifyPayment: vi.fn(),
  getPaymentConfig: vi.fn(async () => mocks.config),
}));
vi.mock("../../../api/propertyApi", () => ({ getPropertyDetails: vi.fn() }));
vi.mock("../../../auth/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Demo", email: "d@x.com" } }),
}));

import Payment from "./Payment";

beforeEach(() => {
  window.sessionStorage.setItem("homlyo_payment_order", JSON.stringify({ order_id: "SEC-PAY-1" }));
});

describe("Payment checkout mode", () => {
  it("shows the sandbox controls when the backend reports the mock provider", async () => {
    mocks.config = { provider: "mock", mode: "test" };
    mocks.session = { provider: "mock", mode: "test", provider_order_id: "mock_order_1" };
    render(<Payment navigateTo={vi.fn()} />);

    expect(await screen.findByText(/simulate success/i)).toBeTruthy();
    expect(screen.getByText(/sandbox \/ test mode/i)).toBeTruthy();
    expect(screen.queryByText(/pay securely/i)).toBeNull();
  });

  it("shows the gateway checkout (no simulate buttons) for Razorpay", async () => {
    mocks.config = { provider: "razorpay", mode: "test", key_id: "rzp_test_x" };
    mocks.session = {
      provider: "razorpay", mode: "test", provider_order_id: "order_1",
      amount_minor: 199900, currency: "INR", client_config: { key_id: "rzp_test_x" },
    };
    render(<Payment navigateTo={vi.fn()} />);

    expect(await screen.findByText(/pay securely/i)).toBeTruthy();
    expect(screen.getByText(/gateway test mode/i)).toBeTruthy();
    expect(screen.queryByText(/simulate success/i)).toBeNull();
  });
});
