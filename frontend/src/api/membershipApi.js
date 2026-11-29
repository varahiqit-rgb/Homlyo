// ============================================================
// HOMLYO - MEMBERSHIPS API
//
// Property Marketplace posting limit + service-specific membership plans.
// The 5-free-listing limit is enforced server-side (properties app); this
// client only ever displays what the backend reports - it is never the
// source of truth for whether a post is allowed.
// ============================================================

import { apiGet, apiPost } from "./api";

export const getMembershipPlans = async () => apiGet("/api/memberships/plans/");

export const getMyMembership = async () => apiGet("/api/memberships/my/");

export const getMyCheckouts = async () => apiGet("/api/memberships/checkout/");

export const createMembershipCheckout = async (planId) =>
  apiPost("/api/memberships/checkout/", { plan_id: planId });

export const getMembershipCheckout = async (checkoutId) =>
  apiGet(`/api/memberships/checkout/${checkoutId}/`);

export const payMembershipCheckout = async (checkoutId, simulate = "success") =>
  apiPost(`/api/memberships/checkout/${checkoutId}/payment/`, { simulate });

export const cancelMembershipCheckout = async (checkoutId) =>
  apiPost(`/api/memberships/checkout/${checkoutId}/cancel/`, {});

export const dismissMembershipCheckout = async (checkoutId) =>
  apiPost(`/api/memberships/checkout/${checkoutId}/dismiss/`, {});

// Gateway flow (mock or live provider) - same contract as security orders:
//   initiate -> provider checkout (Razorpay window when live) -> verify
export const initiateMembershipPayment = async (checkoutId) =>
  apiPost(`/api/memberships/checkout/${checkoutId}/initiate/`, {});

export const verifyMembershipPayment = async (checkoutId, { providerPaymentId, signature }) =>
  apiPost(`/api/memberships/checkout/${checkoutId}/verify/`, {
    provider_payment_id: providerPaymentId,
    signature,
  });
