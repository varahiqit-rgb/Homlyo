import { formatDate, formatDateTime, formatMoney } from "../utils/format";

export const dash = (v) => (v === null || v === undefined || v === "" ? "—" : v);
export const date = (v) => (v ? formatDate(v) : "—");
export const dateTime = (v) => (v ? formatDateTime(v) : "—");
export const money = (amount, currency = "INR") => formatMoney(amount, currency);

/** {"INR": "1500.00", "USD": "20.00"} -> "₹1,500 · $20" */
export const moneyMap = (map) => {
  const entries = Object.entries(map || {});
  if (!entries.length) return money(0);
  return entries.map(([cur, value]) => money(value, cur)).join(" · ");
};

export const humanize = (value) =>
  value ? String(value).replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "—";

export const ROLE_LABELS = {
  user: "User",
  admin: "Admin",
  legal_expert: "Legal Expert",
  security_executive: "Security Executive",
};
