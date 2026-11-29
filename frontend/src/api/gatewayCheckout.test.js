import { describe, it, expect, afterEach } from "vitest";

import { isSandboxSession, openRazorpayCheckout } from "./gatewayCheckout";
import { fieldErrorsFrom, errorMessageFrom } from "../utils/apiErrors";

const SESSION = {
  provider: "razorpay",
  mode: "test",
  provider_order_id: "order_123",
  amount_minor: 99900,
  currency: "INR",
  client_config: { key_id: "rzp_test_key" },
};

// Minimal stand-in for the object Razorpay's checkout.js puts on window.
const installFakeRazorpay = (behaviour) => {
  const calls = {};
  window.Razorpay = class {
    constructor(options) {
      calls.options = options;
      this.handlers = {};
    }
    on(event, fn) {
      this.handlers[event] = fn;
    }
    open() {
      behaviour(calls.options, this.handlers);
    }
  };
  return calls;
};

afterEach(() => {
  delete window.Razorpay;
});

describe("openRazorpayCheckout", () => {
  it("passes only public values and resolves with the gateway's payment id + signature", async () => {
    const calls = installFakeRazorpay((options) =>
      options.handler({ razorpay_payment_id: "pay_1", razorpay_signature: "sig_1" })
    );
    const result = await openRazorpayCheckout(SESSION, { description: "Plan" });

    expect(result).toEqual({ providerPaymentId: "pay_1", signature: "sig_1" });
    expect(calls.options.key).toBe("rzp_test_key");
    expect(calls.options.order_id).toBe("order_123");
    expect(calls.options.amount).toBe(99900);
  });

  it("rejects with the last failure reason when the window is closed", async () => {
    installFakeRazorpay((options, handlers) => {
      handlers["payment.failed"]({ error: { description: "Card declined" } });
      options.modal.ondismiss();
    });
    await expect(openRazorpayCheckout(SESSION)).rejects.toMatchObject({
      message: "Card declined",
      dismissed: true,
    });
  });

  it("treats the mock provider (or no session) as sandbox", () => {
    expect(isSandboxSession(null)).toBe(true);
    expect(isSandboxSession({ provider: "mock" })).toBe(true);
    expect(isSandboxSession(SESSION)).toBe(false);
  });
});

describe("API error helpers", () => {
  it("reads the backend's {detail, errors} shape and flat bodies", () => {
    const nested = { data: { detail: "Price must be greater than zero.", errors: { price: ["Price must be greater than zero."] } } };
    expect(fieldErrorsFrom(nested)).toEqual({ price: "Price must be greater than zero." });

    const flat = { data: { title: ["Title is too short."] } };
    expect(fieldErrorsFrom(flat)).toEqual({ title: "Title is too short." });

    expect(errorMessageFrom({ message: "Network down" })).toBe("Network down");
  });
});
