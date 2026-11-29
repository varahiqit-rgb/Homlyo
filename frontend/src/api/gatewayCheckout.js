// ============================================================
// HOMLYO - payment gateway checkout (browser side)
//
// The backend decides which provider is active and returns it from the
// `initiate` call:
//   { provider, mode, provider_order_id, amount_minor, currency,
//     client_config: { key_id, ... } }      <- public values only
//
//   provider "mock"     -> sandbox; the page uses the server-side sandbox
//                          endpoint (no gateway script is loaded)
//   provider "razorpay" -> Razorpay Checkout is loaded from Razorpay's CDN,
//                          the customer pays in Razorpay's own window, and
//                          the returned payment id + signature are sent to
//                          our backend `verify` endpoint. The browser NEVER
//                          decides that a payment succeeded.
// ============================================================

const RAZORPAY_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

let razorpayScriptPromise = null;

export const isSandboxSession = (session) => !session || session.provider === "mock";

export const loadRazorpayScript = () => {
  if (typeof window === "undefined") return Promise.reject(new Error("No browser window."));
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = RAZORPAY_CHECKOUT_SRC;
      script.async = true;
      script.onload = () =>
        window.Razorpay
          ? resolve(window.Razorpay)
          : reject(new Error("The payment window could not be loaded."));
      script.onerror = () => {
        razorpayScriptPromise = null;
        reject(new Error("The payment window could not be loaded. Check your connection."));
      };
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
};

/**
 * Open Razorpay Checkout for a session returned by an `initiate` endpoint.
 * Resolves with { providerPaymentId, signature } for the backend `verify`
 * call; rejects if the customer closes the window without paying.
 */
export const openRazorpayCheckout = async (session, { name, description, prefill } = {}) => {
  const Razorpay = await loadRazorpayScript();
  const keyId = session?.client_config?.key_id;
  if (!keyId || !session?.provider_order_id) {
    throw new Error("Payment could not be started. Please try again.");
  }

  return new Promise((resolve, reject) => {
    let lastFailure = "";
    const checkout = new Razorpay({
      key: keyId,
      order_id: session.provider_order_id,
      amount: session.amount_minor,
      currency: session.currency || "INR",
      name: name || "HOMLYO",
      description: description || "",
      prefill: prefill || {},
      handler: (response) =>
        resolve({
          providerPaymentId: response.razorpay_payment_id,
          signature: response.razorpay_signature,
        }),
      modal: {
        ondismiss: () => {
          const err = new Error(lastFailure || "The payment window was closed before payment completed.");
          err.dismissed = true;
          reject(err);
        },
      },
    });
    // Razorpay keeps its window open after a failed attempt so the customer
    // can retry; remember the reason in case they close it instead.
    checkout.on("payment.failed", (response) => {
      lastFailure = response?.error?.description || "The payment failed.";
    });
    checkout.open();
  });
};
