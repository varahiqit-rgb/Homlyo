import { apiGet } from "./api";

// One call that powers the three dashboard sections. Every number is
// scoped to the signed-in user and computed server-side from the
// canonical models - Properties / Verification / Secure Property are
// reported as three separate blocks and never conflated.
export const getDashboardSummary = async () => apiGet("/api/dashboard/summary/");

// Per-listing verification / assessment / protection statuses (owner only).
export const getPropertyServices = async () => apiGet("/api/dashboard/property-services/");
