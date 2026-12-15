import { displayLabel } from "../../utils/displayLabel";

/**
 * Status badge. `status` is the raw backend value (e.g. "payment_pending",
 * "approved", "failed"); the CSS maps known values to a colour family and
 * anything unknown falls back to neutral.
 */
export default function Badge({ status, children, className = "" }) {
  const key = String(status || "neutral").toLowerCase().replace(/\s+/g, "_");
  // Sentence case in code (COPY_STANDARD.md) - the badge CSS no longer
  // capitalises every word.
  const label = typeof children === "string"
    ? displayLabel(children)
    : children ?? displayLabel(String(status || "").replace(/_/g, " ") || "unknown");
  return <span className={`ap-badge ap-badge--${key} ${className}`}>{label}</span>;
}
