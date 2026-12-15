import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ShieldHalf,
  ShieldCheck,
  RefreshCw,
  CalendarClock,
  KeyRound,
  ClipboardCheck,
  CreditCard,
  ArrowRight,
  Sparkles,
} from "lucide-react";

import "./PropertySecurity.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader, StatCard } from "../../ui/Card";
import StatusBadge from "../../ui/StatusBadge";
import { ListSkeleton, EmptyState, ErrorState } from "../../ui/States";

import {
  getEligibleProperties,
  getAssessments,
  startAssessment,
  getMySecurity,
  getSecurityPlans,
} from "../../../api/securityApi";
import { getMyOrders } from "../../../api/orderApi";
import { safeSessionSet } from "../../../utils/storage";
import { asList, formatDate, formatINR } from "../../../utils/format";
import { displayLabel } from "../../../utils/displayLabel";

const inr = formatINR;
const fmt = (v) => formatDate(v);

/**
 * SECURE PROPERTY MODULE.
 *
 * Completely separate from Properties (listing) and Verification (document
 * review). This is the protection service workflow:
 *
 *   select property → security assessment → eligibility → choose plan →
 *   order review → (test) payment → backend verification → protection active
 *
 * Nothing here changes a property's public listing visibility. Activation
 * happens only via the server-verified payment flow - the frontend just
 * shows the current stage per property.
 */
function PropertySecurity({ navigateTo }) {
  const [eligible, setEligible] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [security, setSecurity] = useState([]);
  const [orders, setOrders] = useState([]);
  const [plans, setPlans] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [startingId, setStartingId] = useState(null);
  const [actionError, setActionError] = useState("");

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      const [el, as, se, or, pl] = await Promise.all([
        getEligibleProperties(),
        getAssessments(),
        getMySecurity(),
        getMyOrders(),
        getSecurityPlans(),
      ]);
      setEligible(asList(el));
      setAssessments(asList(as));
      setSecurity(asList(se));
      setOrders(asList(or));
      setPlans(asList(pl));
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load your security overview.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Latest record per property_id, so a card shows the current stage only.
  const latestBy = (rows) => {
    const m = new Map();
    rows.forEach((r) => {
      const k = r.property_id;
      if (!m.has(k)) m.set(k, r);
    });
    return m;
  };
  const assessBy = useMemo(() => latestBy(assessments), [assessments]);
  const securityBy = useMemo(() => latestBy(security.filter((s) => s.status !== "cancelled")), [security]);
  const orderBy = useMemo(
    () => latestBy(orders.filter((o) => o.status !== "cancelled")),
    [orders]
  );

  const recommendPlan = (planId) =>
    plans.find((p) => p.id === planId) || null;

  const stageFor = (propId) => {
    const sec = securityBy.get(propId);
    const order = orderBy.get(propId);

    // Protection is "active" when either a PropertySecurity row is active,
    // or the tested payment pipeline has activated a paid SecurityOrder.
    const activeOrder =
      order && order.status === "active" && order.payment_status === "paid"
        ? order
        : null;
    if (sec?.status === "active" || activeOrder) {
      return {
        key: "active",
        sec: sec?.status === "active"
          ? sec
          : {
              plan_name: activeOrder.plan_name,
              start_date: activeOrder.start_date,
              end_date: activeOrder.end_date,
              security_code: null,
            },
      };
    }
    if (sec?.status === "expired") return { key: "expired", sec };

    if (order && order.payment_status !== "paid") return { key: "payment_pending", order };

    const a = assessBy.get(propId);
    if (a && a.status === "completed") return { key: "plan_selection", assessment: a };
    if (a && ["requested", "scheduled", "in_progress"].includes(a.status))
      return { key: "assessment", assessment: a };

    return { key: "not_protected" };
  };

  const beginAssessment = async (prop) => {
    setStartingId(prop.id);
    setActionError("");
    try {
      await startAssessment(prop.id);
      await load();
    } catch (err) {
      setActionError(err?.message || "Couldn't start the assessment.");
    } finally {
      setStartingId(null);
    }
  };

  const choosePlan = (prop, assessment) => {
    // Hand the property to the Security Plans picker (its existing contract).
    safeSessionSet(
      "homlyo_selected_property",
      JSON.stringify({ id: prop.id, title: prop.title })
    );
    if (assessment?.recommended_plan) {
      safeSessionSet("homlyo_recommended_plan", String(assessment.recommended_plan));
    }
    navigateTo("security-plans");
  };

  const continuePayment = (order) => {
    safeSessionSet("homlyo_pending_security_order", JSON.stringify(order));
    navigateTo("order-review");
  };

  const protectedIds = useMemo(() => {
    const s = new Set();
    [...securityBy.values()].forEach((r) => r.status === "active" && s.add(r.property_id));
    orders
      .filter((o) => o.status === "active" && o.payment_status === "paid")
      .forEach((o) => s.add(o.property_id));
    return s;
  }, [securityBy, orders]);

  const counts = {
    protected: protectedIds.size,
    assessing: [...assessBy.values()].filter((a) =>
      ["requested", "scheduled", "in_progress"].includes(a.status)
    ).length,
    paymentPending: [...orderBy.values()].filter(
      (o) => o.payment_status !== "paid" && !protectedIds.has(o.property_id)
    ).length,
    total: eligible.length,
  };

  /* ---- per-property card ---- */
  const renderCard = (prop) => {
    const stage = stageFor(prop.id);
    const loc = prop.city ? `${prop.city}, ${prop.state}` : "—";

    return (
      <Card key={prop.id} className={`protection-card protection-card--${stage.key}`}>
        <div className="protection-card__head">
          <div>
            <strong>{prop.title}</strong>
            <div className="sp-muted">{loc}</div>
          </div>
          <StatusBadge status={stage.key === "not_protected" ? "not_protected" : stage.key} size="lg" />
        </div>

        {/* ACTIVE PROTECTION */}
        {stage.key === "active" && (
          <>
            <dl className="sp-dl">
              <div><dt>Plan</dt><dd>{stage.sec.plan_name || "Security plan"}</dd></div>
              <div>
                <dt><CalendarClock size={13} /> Coverage</dt>
                <dd>{fmt(stage.sec.start_date)} – {fmt(stage.sec.end_date)}</dd>
              </div>
              {stage.sec.security_code && (
                <div>
                  <dt><KeyRound size={13} /> Security code</dt>
                  <dd>{stage.sec.security_code}</dd>
                </div>
              )}
            </dl>
            <div className="sp-actions">
              <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("inspections")}>
                <ClipboardCheck size={15} /> Inspections
              </button>
              <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("payments")}>
                <CreditCard size={15} /> Payment
              </button>
              <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("orders")}>
                Renew protection
              </button>
            </div>
          </>
        )}

        {/* PAYMENT PENDING */}
        {stage.key === "payment_pending" && (
          <>
            <p className="sp-note">
              Order <strong>{stage.order.order_id}</strong> is awaiting payment
              ({inr(stage.order.amount)}). Protection activates only after the
              server verifies the payment.
            </p>
            <div className="sp-actions">
              <button className="hm-btn" onClick={() => continuePayment(stage.order)}>
                Continue to payment <ArrowRight size={15} />
              </button>
              <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("orders")}>
                View order
              </button>
            </div>
          </>
        )}

        {/* ASSESSMENT IN PROGRESS */}
        {stage.key === "assessment" && (
          <>
            <dl className="sp-dl">
              <div><dt>Assessment</dt><dd>{displayLabel(stage.assessment.status_display)}</dd></div>
              <div><dt>Eligibility</dt><dd><StatusBadge status={stage.assessment.eligibility} /></dd></div>
              {stage.assessment.scheduled_date && (
                <div><dt>Inspection</dt><dd>{fmt(stage.assessment.scheduled_date)}</dd></div>
              )}
            </dl>
            {stage.assessment.notes && <p className="sp-note">{stage.assessment.notes}</p>}
            <p className="sp-hint">
              We'll confirm eligibility and recommend a plan. You'll be able to
              choose a plan here once the assessment completes.
            </p>
          </>
        )}

        {/* ASSESSMENT COMPLETE → CHOOSE PLAN */}
        {stage.key === "plan_selection" && (
          <>
            <dl className="sp-dl">
              <div><dt>Assessment</dt><dd>Completed</dd></div>
              <div><dt>Eligibility</dt><dd><StatusBadge status={stage.assessment.eligibility} /></dd></div>
              {stage.assessment.recommended_plan_name && (
                <div>
                  <dt><Sparkles size={13} /> Recommended</dt>
                  <dd>
                    {stage.assessment.recommended_plan_name}
                    {recommendPlan(stage.assessment.recommended_plan) &&
                      ` · ${inr(recommendPlan(stage.assessment.recommended_plan).price)}`}
                  </dd>
                </div>
              )}
            </dl>
            <div className="sp-actions">
              <button
                className="hm-btn"
                disabled={stage.assessment.eligibility === "not_eligible"}
                onClick={() => choosePlan(prop, stage.assessment)}
              >
                Choose a protection plan <ArrowRight size={15} />
              </button>
            </div>
          </>
        )}

        {/* NOT PROTECTED */}
        {stage.key === "not_protected" && (
          <>
            <p className="sp-hint">
              This property isn't protected yet. Start a security assessment to
              check eligibility and get a plan recommendation.
            </p>
            <div className="sp-actions">
              <button
                className="hm-btn"
                disabled={startingId === prop.id}
                onClick={() => beginAssessment(prop)}
              >
                {startingId === prop.id ? "Starting…" : "Start security assessment"}
              </button>
              <button className="hm-btn hm-btn--ghost" onClick={() => choosePlan(prop)}>
                Skip to plans
              </button>
            </div>
          </>
        )}

        {stage.key === "expired" && (
          <>
            <p className="sp-note">Protection for this property has expired.</p>
            <div className="sp-actions">
              <button className="hm-btn" onClick={() => choosePlan(prop)}>
                Renew protection
              </button>
            </div>
          </>
        )}
      </Card>
    );
  };

  return (
    <AppShell active="security" navigateTo={navigateTo} title="Property Protection">
      <PageHeader
        title="Property Protection"
        subtitle="Protect a property through HOMLYO — completely separate from the Property Marketplace and Property Verification."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      {actionError && <div className="hm-alert hm-alert--error">{actionError}</div>}

      {status === "ready" && (
        <div className="ap-grid ap-grid--stats" style={{ marginBottom: 24 }}>
          <StatCard icon={ShieldCheck} tone="green" value={counts.protected} label="Protected properties" />
          <StatCard icon={ClipboardCheck} tone="amber" value={counts.assessing} label="Assessment in progress" />
          <StatCard icon={CreditCard} tone="amber" value={counts.paymentPending} label="Payment pending" />
          <StatCard icon={ShieldHalf} tone="blue" value={counts.total} label="Your properties" />
        </div>
      )}

      {status === "loading" ? (
        <ListSkeleton rows={4} />
      ) : status === "error" ? (
        <ErrorState message={error} onRetry={load} />
      ) : eligible.length === 0 ? (
        <EmptyState
          icon={ShieldHalf}
          title="No properties to protect yet"
          message="List a property first — you can secure it whether or not it's publicly listed."
          action={
            <button className="hm-btn" onClick={() => navigateTo("add-property")}>
              List a property
            </button>
          }
        />
      ) : (
        <div className="protection-grid">{eligible.map(renderCard)}</div>
      )}

      {/* Available plans strip */}
      {status === "ready" && plans.length > 0 && (
        <Card title="Available protection plans" style={{ marginTop: 24 }}>
          <div className="sp-plans">
            {plans.map((pl) => (
              <div className="sp-plan" key={pl.id}>
                <div className="sp-plan__name">{pl.name}</div>
                <div className="sp-plan__price">
                  {inr(pl.price)}
                  <span> / {pl.duration_months} mo</span>
                </div>
                <ul className="sp-plan__feats">
                  {(pl.features || []).slice(0, 4).map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <button
            className="hm-btn hm-btn--ghost hm-btn--block"
            style={{ marginTop: 14 }}
            onClick={() => navigateTo("security-plans")}
          >
            Compare all plans
          </button>
        </Card>
      )}
    </AppShell>
  );
}

export default PropertySecurity;
