/**
 * Status badge. `status` is the raw backend value (e.g. "payment_pending",
 * "approved", "failed"); the CSS maps known values to a colour family and
 * anything unknown falls back to neutral.
 */
export default function Badge({ status, children, className = "" }) {
  const key = String(status || "neutral").toLowerCase().replace(/\s+/g, "_");
  const label =
    children ?? (String(status || "").replace(/_/g, " ") || "unknown");
  return <span className={`ap-badge ap-badge--${key} ${className}`}>{label}</span>;
}
