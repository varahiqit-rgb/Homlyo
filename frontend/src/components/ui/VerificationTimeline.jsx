import { Check, Loader2, Circle, X } from "lucide-react";
import "./VerificationTimeline.css";

/**
 * Reusable verification progress tracker.
 *
 * `steps` is the server-derived array from
 * `Property.verification_timeline()` (also embedded in the property
 * serializer and the dashboard summary). Each step is
 * `{ key, label, state }` where `state` is one of:
 *   completed | current | pending | rejected
 *
 * This component is display-only. The workflow lives entirely in the
 * backend - nothing here can advance, skip or complete a step, so it is
 * safe to reuse on the dashboard, the Verification page, property details
 * and the admin review screen.
 *
 * `descriptions` optionally maps a step key -> helper text.
 * `compact` renders the tight dashboard variant.
 */
const DEFAULT_DESCRIPTIONS = {
  submitted: "Your property has been submitted for verification.",
  documents_received: "Your property documents have been received successfully.",
  in_review: "Our verification team is reviewing the submitted documents.",
  admin_review: "The property is under final administrative review.",
  decision: "The final verification outcome will appear here.",
};

function StepIcon({ state }) {
  if (state === "completed") return <Check size={14} strokeWidth={3} />;
  if (state === "current") return <Loader2 size={14} className="vt-spin" />;
  if (state === "rejected") return <X size={14} strokeWidth={3} />;
  return <Circle size={8} fill="currentColor" />;
}

export default function VerificationTimeline({
  steps = [],
  descriptions = DEFAULT_DESCRIPTIONS,
  compact = false,
}) {
  if (!steps.length) return null;

  return (
    <ol className={`vt${compact ? " vt--compact" : ""}`} aria-label="Verification progress">
      {steps.map((step, i) => (
        <li key={step.key} className={`vt-step vt-step--${step.state}`}>
          <span className="vt-rail" aria-hidden="true">
            <span className="vt-node">
              <StepIcon state={step.state} />
            </span>
            {i < steps.length - 1 && <span className="vt-line" />}
          </span>
          <span className="vt-body">
            <span className="vt-label">
              {step.label}
              {step.state === "current" && <em className="vt-now"> · In progress</em>}
              {step.state === "rejected" && <em className="vt-now vt-now--bad"> · Action needed</em>}
            </span>
            {!compact && (
              <span className="vt-desc">
                {descriptions[step.key] || DEFAULT_DESCRIPTIONS[step.key] || ""}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
