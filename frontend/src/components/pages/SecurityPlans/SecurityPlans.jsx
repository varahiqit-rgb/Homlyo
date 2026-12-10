import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Check, ArrowRight, X } from "lucide-react";

import "./SecurityPlans.css";

import AppShell from "../../ui/AppShell";
import { PageHeader } from "../../ui/Card";
import { CardSkeletonGrid, EmptyState, ErrorState } from "../../ui/States";

import { getSecurityPlans, createSecurityOrder } from "../../../api/orderApi";
import { getProperties } from "../../../api/propertyApi";
import {
  safeSessionSet,
  safeSessionGet,
  parseJSON,
} from "../../../utils/storage";
import { asList, formatINR } from "../../../utils/format";
import usePaymentsDisabled from "../../../hooks/usePaymentsDisabled";
import PaymentsUnavailableNotice from "../Payment/PaymentsUnavailableNotice";

const inr = formatINR;


// Only the plan's own features from the server are shown. The old
// hard-coded fallback list (monitoring, instant alerts, emergency response)
// described services that are not confirmed, so it was removed (Phase 1, D3).
const planFeatures = (plan) =>
  Array.isArray(plan?.features) ? plan.features.filter(Boolean) : [];

/**
 * Security Plans -> Order creation.
 * Creating an order calls POST /api/security/orders/. The backend checks
 * the caller OWNS the chosen property (IDOR-proof) and blocks duplicate
 * active/pending orders. On success the created order is stashed for the
 * Order Review screen.
 */
function SecurityPlans({ navigateTo }) {
  const [plans, setPlans] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");

  // property picker modal
  const [modalPlan, setModalPlan] = useState(null);
  const [properties, setProperties] = useState([]);
  const [propsLoading, setPropsLoading] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState("");
  const [creating, setCreating] = useState(false);
  const [modalError, setModalError] = useState("");
  // Payments switched off on the server: plans stay browsable, ordering is off.
  const paymentsDisabled = usePaymentsDisabled();

  const preselected = parseJSON(safeSessionGet("homlyo_selected_property"));

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      setPlans(asList(await getSecurityPlans()));
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load security plans.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openPicker = async (plan) => {
    setModalPlan(plan);
    setModalError("");
    setSelectedProperty(preselected?.id ? String(preselected.id) : "");
    setPropsLoading(true);
    try {
      // ?mine=1 -> only the user's own properties.
      setProperties(asList(await getProperties("mine=1")));
    } catch (err) {
      setModalError(err?.message || "Unable to load your properties.");
    } finally {
      setPropsLoading(false);
    }
  };

  const closePicker = () => {
    if (creating) return;
    setModalPlan(null);
  };

  const confirmOrder = async () => {
    if (!selectedProperty) {
      setModalError("Please select a property.");
      return;
    }
    setCreating(true);
    setModalError("");
    try {
      const order = await createSecurityOrder(
        Number(selectedProperty),
        Number(modalPlan.id)
      );
      // Order Review reads this.
      safeSessionSet("homlyo_pending_security_order", JSON.stringify(order));
      setModalPlan(null);
      navigateTo("order-review");
    } catch (err) {
      // Surface the backend's own message (ownership / duplicate / etc.)
      setModalError(err?.message || "Unable to create the security order.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <AppShell active="security-plans" navigateTo={navigateTo} title="Protection Plans">
      <PageHeader
        title="Protection Plans"
        subtitle="Choose the Property Protection plan that fits your property."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("orders")}>
            My orders
          </button>
        }
      />

      {paymentsDisabled && <PaymentsUnavailableNotice style={{ marginBottom: 20 }} />}

      {status === "loading" ? (
        <CardSkeletonGrid count={3} />
      ) : status === "error" ? (
        <ErrorState message={error} onRetry={load} />
      ) : plans.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No plans available"
          message="Protection plans are being set up. Please check back soon."
          action={<button className="hm-btn hm-btn--ghost" onClick={load}>Refresh</button>}
        />
      ) : (
        <div className="sp-grid">
          {plans.map((plan, i) => (
            <article className={`sp-card${i === 1 ? " sp-card--featured" : ""}`} key={plan.id}>
              <div className="sp-icon"><ShieldCheck size={22} /></div>
              <h3>{plan.name}</h3>
              <p className="sp-desc">{plan.description || "Professional property protection."}</p>
              <div className="sp-price">
                {inr(plan.price ?? plan.monthly_price)}
                <span>
                  {" "}/ {Number(plan.duration_months || 1) === 1 ? "month" : `${plan.duration_months} months`}
                </span>
              </div>
              {planFeatures(plan).length > 0 && (
                <ul className="sp-features">
                  {planFeatures(plan).map((f) => (
                    <li key={f}><Check size={15} /> {f}</li>
                  ))}
                </ul>
              )}
              <button
                className={`hm-btn hm-btn--block${i === 1 ? "" : " hm-btn--ghost"}`}
                onClick={() => openPicker(plan)}
                disabled={paymentsDisabled}
              >
                {paymentsDisabled ? "Payments unavailable" : <>Choose plan <ArrowRight size={16} /></>}
              </button>
            </article>
          ))}
        </div>
      )}

      {/* ---- Property picker modal ---- */}
      {modalPlan && (
        <div className="sp-modal-scrim" onClick={closePicker}>
          <div className="sp-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button className="sp-modal__close" onClick={closePicker} aria-label="Close">
              <X size={18} />
            </button>
            <div className="sp-icon"><ShieldCheck size={22} /></div>
            <h2>{modalPlan.name}</h2>
            <p className="sp-desc">
              {inr(modalPlan.price ?? modalPlan.monthly_price)} ·{" "}
              {Number(modalPlan.duration_months || 1) === 1 ? "monthly" : `${modalPlan.duration_months} months`}
            </p>

            <div className="hm-field" style={{ marginTop: 16 }}>
              <label className="hm-label" htmlFor="sp-property">Apply to which property?</label>
              {propsLoading ? (
                <div className="sp-modal__loading"><span className="hm-spinner" /> Loading your properties…</div>
              ) : properties.length === 0 ? (
                <div className="hm-alert hm-alert--info">
                  You have no properties yet.{" "}
                  <button className="au-link-btn" onClick={() => navigateTo("add-property")}>List one</button>.
                </div>
              ) : (
                <select
                  id="sp-property"
                  className="hm-select"
                  value={selectedProperty}
                  onChange={(e) => setSelectedProperty(e.target.value)}
                >
                  <option value="">Select a property</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}{p.city ? ` — ${p.city}` : ""}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {modalError && (
              <div className="hm-alert hm-alert--error" style={{ marginTop: 12 }} role="alert">
                {modalError}
              </div>
            )}

            <div className="sp-modal__actions">
              <button className="hm-btn hm-btn--ghost" onClick={closePicker} disabled={creating}>
                Cancel
              </button>
              <button
                className="hm-btn"
                onClick={confirmOrder}
                disabled={creating || !selectedProperty || properties.length === 0}
              >
                {creating ? <><span className="hm-spinner" /> Creating…</> : <>Continue <ArrowRight size={16} /></>}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default SecurityPlans;
