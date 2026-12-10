import {
  Clock3,
  FileCheck2,
  Search,
  ShieldCheck,
  ShieldAlert,
  BadgeCheck,
  XCircle,
  RotateCcw,
  CalendarClock,
  Loader2,
  CircleSlash,
} from "lucide-react";

/**
 * Domain status badge: icon + human label + colour, driven by the raw
 * backend value so the UI can never disagree with the server.
 *
 * Covers both Property Verification (property/document review states)
 * and Property Protection (protection lifecycle states). Never relies on
 * colour alone - every badge carries an icon and a text label.
 */
const MAP = {
  // --- property / Property Verification (legal team) ---
  // Opt-in (Phase 4): the owner hasn't asked for verification.
  not_requested: { label: "Verification not requested", icon: CircleSlash, key: "not_requested" },
  pending: { label: "Verification Requested", icon: Clock3, key: "pending" },
  documents_received: { label: "Documents Received", icon: FileCheck2, key: "documents_received" },
  in_review: { label: "Under Review by Legal Team", icon: Search, key: "in_review" },
  in_verification: { label: "Under Review by Legal Team", icon: Search, key: "in_review" },
  admin_review: { label: "Under Review by Legal Team", icon: Search, key: "in_review" },
  approved: { label: "Legally Verified", icon: BadgeCheck, key: "approved" },
  verified: { label: "Legally Verified", icon: BadgeCheck, key: "verified" },
  rejected: { label: "Verification Declined", icon: XCircle, key: "rejected" },
  resubmission_required: { label: "Resubmission Required", icon: RotateCcw, key: "resubmission_required" },

  // --- per-document ---
  uploaded: { label: "Uploaded", icon: Clock3, key: "uploaded" },
  received: { label: "Received", icon: FileCheck2, key: "received" },
  needs_correction: { label: "Needs Correction", icon: ShieldAlert, key: "needs_correction" },

  // --- Property Protection ---
  not_protected: { label: "Not Protected", icon: CircleSlash, key: "not_protected" },
  requested: { label: "Assessment Requested", icon: CalendarClock, key: "requested" },
  scheduled: { label: "Inspection Scheduled", icon: CalendarClock, key: "scheduled" },
  in_progress: { label: "Inspection In Progress", icon: Loader2, key: "in_progress" },
  completed: { label: "Assessment Completed", icon: FileCheck2, key: "completed" },
  assessment_pending: { label: "Assessment Pending", icon: CalendarClock, key: "assessment_pending" },
  payment_pending: { label: "Payment Pending", icon: Clock3, key: "payment_pending" },
  active: { label: "Protection Active", icon: ShieldCheck, key: "active" },
  paid: { label: "Paid", icon: ShieldCheck, key: "paid" },
  failed: { label: "Payment Failed", icon: XCircle, key: "failed" },
  cancelled: { label: "Cancelled", icon: XCircle, key: "cancelled" },
  expired: { label: "Protection Expired", icon: ShieldAlert, key: "expired" },
};

export default function StatusBadge({ status, label, size = "sm", className = "" }) {
  const raw = String(status || "neutral").toLowerCase();
  const meta = MAP[raw] || { label: raw.replace(/_/g, " "), icon: null, key: "neutral" };
  const Icon = meta.icon;
  return (
    <span
      className={`ap-badge ap-badge--${meta.key}${size === "lg" ? " ap-badge--lg" : ""} ${className}`}
    >
      {Icon && <Icon size={size === "lg" ? 15 : 13} />}
      {label || meta.label}
    </span>
  );
}
