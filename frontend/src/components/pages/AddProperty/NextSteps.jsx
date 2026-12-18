import { useEffect, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  ShieldHalf,
  SkipForward,
  TriangleAlert,
} from "lucide-react";

import ConfirmDialog from "../../ui/ConfirmDialog";
import { getSecurityPlans, startAssessment } from "../../../api/securityApi";
import { arePaymentsDisabled, getPaymentConfig } from "../../../api/paymentApi";
import { formatINR } from "../../../utils/format";

const PLAN_ORDER = ["basic", "standard", "premium"];

/**
 * NEXT STEPS (optional) after a listing is posted.
 *
 * Only offers what the backend really does:
 *  - Property Verification: opens the Verification page for this listing,
 *    where the owner uploads the required documents and confirms the
 *    request (POST /request-verification/ - nothing is requested here).
 *  - Security Assessment: POST /api/security/assessments/ after an explicit
 *    confirmation. Free; no payment involved.
 *  - Property Protection (Basic / Standard / Premium): plans come from
 *    /api/security/plans/. Buying one needs payments; while the server
 *    reports payments as switched off, the plans are shown as unavailable.
 *  - Skip for now.
 */
export default function NextSteps({ property, navigateTo, uploadIssues = [] }) {
  const [plans, setPlans] = useState({ status: "loading", rows: [] });
  const [paymentsOff, setPaymentsOff] = useState(null); // null = unknown
  const [confirmAssess, setConfirmAssess] = useState(false);
  const [assess, setAssess] = useState({ status: "idle", error: "" }); // idle | busy | done | error

  useEffect(() => {
    let alive = true;
    getSecurityPlans()
      .then((rows) => alive && setPlans({ status: "ready", rows: Array.isArray(rows) ? rows : rows?.results || [] }))
      .catch(() => alive && setPlans({ status: "error", rows: [] }));
    getPaymentConfig()
      .then((c) => alive && setPaymentsOff(arePaymentsDisabled(c)))
      .catch(() => alive && setPaymentsOff(true)); // unknown -> don't offer purchase
    return () => {
      alive = false;
    };
  }, []);

  const requestAssessment = async () => {
    setAssess({ status: "busy", error: "" });
    try {
      await startAssessment(property.id);
      setAssess({ status: "done", error: "" });
      setConfirmAssess(false);
    } catch (err) {
      setAssess({ status: "error", error: err?.message || "The assessment couldn't be requested." });
      setConfirmAssess(false);
    }
  };

  const sortedPlans = [...plans.rows].sort(
    (a, b) => PLAN_ORDER.indexOf(a.plan_type) - PLAN_ORDER.indexOf(b.plan_type),
  );

  return (
    <div className="ns">
      <div className="ns__done" role="status">
        <CheckCircle2 size={40} aria-hidden="true" />
        <div>
          <h2>Your listing is live</h2>
          <p>
            <strong>{property.title}</strong> is now in the Property Marketplace. Everything below is optional -
            you can also start any of it later from your dashboard.
          </p>
        </div>
      </div>

      {uploadIssues.length > 0 && (
        <div className="hm-alert hm-alert--error" role="alert">
          <TriangleAlert size={16} aria-hidden="true" style={{ verticalAlign: "-3px" }} /> Some photos didn't upload:
          <ul className="lf-errlist">{uploadIssues.map((m) => <li key={m}>{m}</li>)}</ul>
          <button className="au-link-btn" onClick={() => navigateTo("edit-property", property.id)}>
            Add them from Edit property
          </button>
        </div>
      )}

      <h3 className="ns__title">Next steps <span className="lf-opt">Optional</span></h3>
      <div className="ns__grid">
        <article className="ns-card">
          <span className="ns-card__icon"><BadgeCheck size={20} aria-hidden="true" /></span>
          <h4>Property Verification</h4>
          <p>A separate, optional service: our legal team reviews your ownership and address documents and adds a
            “Legally verified” badge. It hasn't started and only starts if you request it.</p>
          <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("verification", property.id)}>
            About verification <ArrowRight size={15} aria-hidden="true" />
          </button>
        </article>

        <article className="ns-card">
          <span className="ns-card__icon"><ClipboardCheck size={20} aria-hidden="true" /></span>
          <h4>Security assessment</h4>
          <p>A free assessment of the property's security. The team schedules a visit and recommends a protection
            plan. No payment is taken.</p>
          {assess.status === "done" ? (
            <p className="ns-card__ok" role="status"><CheckCircle2 size={15} aria-hidden="true" /> Assessment requested.
              {" "}<button className="au-link-btn" onClick={() => navigateTo("security")}>Track it</button></p>
          ) : (
            <>
              <button className="hm-btn hm-btn--ghost" disabled={assess.status === "busy"}
                onClick={() => setConfirmAssess(true)}>
                Request assessment
              </button>
              {assess.status === "error" && <p className="hm-error-text" role="alert">{assess.error}</p>}
            </>
          )}
        </article>

        <article className="ns-card ns-card--wide">
          <span className="ns-card__icon"><ShieldHalf size={20} aria-hidden="true" /></span>
          <h4>Property Protection</h4>
          {paymentsOff && (
            <p className="ns-card__muted">
              Protection plans need an online payment, and payments are switched off on this site right now, so
              plans can't be bought yet. You can still request a free Security Assessment.
            </p>
          )}
          {plans.status === "loading" ? (
            <p className="ns-card__muted">Loading plans…</p>
          ) : plans.status === "error" ? (
            <p className="ns-card__muted">Plans couldn't be loaded.</p>
          ) : sortedPlans.length === 0 ? (
            <p className="ns-card__muted">No protection plans are available at the moment.</p>
          ) : (
            <ul className="ns-plans">
              {sortedPlans.map((plan) => (
                <li key={plan.id} className={`ns-plan ns-plan--${plan.plan_type}`}>
                  <strong>{plan.name}</strong>
                  <span>{formatINR(plan.price)} · {plan.duration_months} month{plan.duration_months === 1 ? "" : "s"}</span>
                  {paymentsOff === false ? (
                    <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("security-plans")}>
                      View plan
                    </button>
                  ) : (
                    <span className="ap-badge ap-badge--neutral">Not available yet</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>

      <div className="ns__foot">
        <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("property-details", property.id)}>
          <Eye size={15} aria-hidden="true" /> View listing
        </button>
        <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("my-properties")}>
          <SkipForward size={15} aria-hidden="true" /> Skip for now
        </button>
      </div>

      <ConfirmDialog
        open={confirmAssess}
        title="Request a security assessment?"
        message={`The security team will contact you to schedule a visit to "${property.title}". It's free; no payment is taken.`}
        confirmLabel="Request assessment"
        busy={assess.status === "busy"}
        onConfirm={requestAssessment}
        onClose={() => setConfirmAssess(false)}
      />
    </div>
  );
}
