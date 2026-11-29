import {
  apiGet,
  apiPost,
} from "./api";

export const getSecurityPlans = async () => {
  return await apiGet("/api/security/plans/");
};

export const getMyOrders = async () => {
  return await apiGet("/api/security/orders/");
};

export const createSecurityOrder = async (
  propertyId,
  planId
) => {
  return await apiPost("/api/security/orders/", {
    property_id: propertyId,
    plan_id: planId,
  });
};

export const getSecurityOrder = async (orderId) => {
  return await apiGet(
    `/api/security/orders/${orderId}/`
  );
};

