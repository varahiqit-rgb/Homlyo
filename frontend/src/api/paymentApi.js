// ============================================================
// HOMLYO - PAYMENT API
//
// The backend is the ONLY authority on whether a payment succeeded.
// The frontend never sets payment status - it asks the server.
// ============================================================

import { apiGet, apiPost } from "./api";

// Fetch an order the caller owns (used by the checkout screens).
export const getPaymentOrder = async (orderId) =>
  apiGet(`/api/security/orders/${orderId}/`);

export const getPaymentStatus = async (orderId) =>
  apiGet(`/api/security/orders/${orderId}/`);

// ------------------------------------------------------------
// Sandbox one-call payment (mock provider).
// Runs the full server-side pipeline:
//   provider order -> transaction -> signature gen + verify ->
//   amount check -> capture -> order update -> receipt email.
// `simulate` lets the Test Payment UI exercise success / failure.
// ------------------------------------------------------------
export const sandboxPay = async (orderId, simulate = "success") =>
  apiPost(`/api/security/orders/${orderId}/payment/`, { simulate });

// Back-compat alias.
export const makePayment = async (orderId) => sandboxPay(orderId, "success");

// ------------------------------------------------------------
// Gateway flow (works for mock now, and unchanged for a live provider).
//   1) initiate -> returns { provider, provider_order_id, client_config, ... }
//   2) run the provider checkout (mock: values are in client_config)
//   3) verify -> server checks the signature + amount, then activates
// ------------------------------------------------------------
export const initiatePayment = async (orderId) =>
  apiPost(`/api/payments/orders/${orderId}/initiate/`, {});

export const verifyPayment = async (orderId, { providerPaymentId, signature }) =>
  apiPost(`/api/payments/orders/${orderId}/verify/`, {
    provider_payment_id: providerPaymentId,
    signature,
  });

export const cancelPayment = async (orderId) =>
  apiPost(`/api/payments/orders/${orderId}/cancel/`, {});

// Payment history for the signed-in user (read-only, server-scoped).
export const getMyPayments = async () => apiGet("/api/payments/mine/");

// ------------------------------------------------------------
// Read helpers (derive from server data only)
// ------------------------------------------------------------
export const isPaymentCompleted = (order) => order?.payment_status === "paid";

export const getPaymentStatusLabel = (status) => {
  switch (status) {
    case "paid":
      return "Paid";
    case "pending":
      return "Payment Pending";
    case "failed":
      return "Payment Failed";
    case "refunded":
      return "Refunded";
    default:
      return "Unknown";
  }
};

// Active provider / mode for the checkout UI (public values only).
// With payments switched off the server answers
//   { provider: "disabled", enabled: false, mode: "disabled", currency: "INR" }
export const getPaymentConfig = async () => apiGet("/api/payments/config/");

export const PAYMENTS_UNAVAILABLE_MESSAGE = "Payments are temporarily unavailable.";

// True only when the server SAYS payments are off. An unknown config (not
// loaded / request failed) is not treated as disabled - the server still
// refuses every payment call with 503 if they are.
export const arePaymentsDisabled = (config) =>
  Boolean(config) && (config.enabled === false || config.provider === "disabled");
