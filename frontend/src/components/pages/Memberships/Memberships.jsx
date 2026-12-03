import { useCallback, useEffect, useState } from "react";
import { Crown, Check, ArrowRight, Building2, BadgeCheck, ShieldHalf } from "lucide-react";

import "./Memberships.css";

import AppShell from "../../ui/AppShell";
import { PageHeader, StatCard } from "../../ui/Card";
import { CardSkeletonGrid, EmptyState, ErrorState } from "../../ui/States";

import {
  getMembershipPlans,
  getMyMembership,
  createMembershipCheckout,
} from "../../../api/membershipApi";
import { safeSessionSet } from "../../../utils/storage";
import { SERVICE_NAMES, FREE_LISTING_LIMIT } from "../../../constants/serviceNames";
import { asList, formatINR } from "../../../utils/format";
import usePaymentsDisabled from "../../../hooks/usePaymentsDisabled";
import PaymentsUnavailableNotice from "../Payment/PaymentsUnavailableNotice";

const inr = formatINR;


function ServiceChips({ plan }) {
  return (
    <div className="mem-chips">
      {plan.covers_marketplace && (
        <span className="mem-chip"><Building2 size={13} /> {SERVICE_NAMES.MARKETPLACE}</span>
      )}
      {plan.covers_verification && (
        <span className="mem-chip"><BadgeCheck size={13} /> {SERVICE_NAMES.VERIFICATION}</span>
      )}
      {plan.covers_protection && (
        <span className="mem-chip"><ShieldHalf size={13} /> {SERVICE_NAMES.PROTECTION}</span>
      )}
    </div>
  );
}

/**
 * Service-specific memberships: plan comparison + current entitlement.
 *
 * A plan's chips only ever show the services it ACTUALLY covers (backend
 * fields covers_marketplace/covers_verification/covers_protection) - never
 * inferred, so a plan is never shown "active" for a service it doesn't
 * grant. Selecting a plan creates a real MembershipCheckout server-side and
 * routes to the sandbox payment screen - membership is never marked active
 * until that payment is verified by the backend.
 */
function Memberships({ navigateTo }) {
  const [plans, setPlans] = useState([]);
  const [my, setMy] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [selecting, setSelecting] = useState(null);
  // Payments switched off on the server: plans stay browsable, checkout is off.
  const paymentsDisabled = usePaymentsDisabled();

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      const [p, m] = await Promise.all([getMembershipPlans(), getMyMembership()]);
      setPlans(asList(p));
      setMy(m);
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load membership plans.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const activePlanIds = new Set((my?.memberships || []).filter((m) => m.is_active_now).map((m) => m.plan?.id));

  const selectPlan = async (plan) => {
    setSelecting(plan.id);
    try {
      const checkout = await createMembershipCheckout(plan.id);
      safeSessionSet("homlyo_pending_membership_checkout", JSON.stringify(checkout));
      navigateTo("membership-payment");
    } catch (err) {
      setError(err?.message || "Unable to start checkout for this plan.");
    } finally {
      setSelecting(null);
    }
  };

  return (
    <AppShell active="memberships" navigateTo={navigateTo} title="Memberships">
      <PageHeader
        title="Memberships"
        subtitle="Service-specific entitlements for Property Marketplace, Property Verification, and Property Protection."
      />

      {my && (
        <div className="ap-grid ap-grid--stats dash-stats-4" style={{ marginBottom: 24 }}>
          <StatCard
            icon={Building2}
            tone="blue"
            value={`${Math.min(my.free_used, my.free_limit)}/${my.free_limit}`}
            label="Free listings used"
          />
          <StatCard icon={Crown} tone="amber" value={my.free_remaining} label="Free listings remaining" />
          <StatCard
            icon={Building2}
            tone={my.has_marketplace_membership ? "green" : "violet"}
            value={my.has_marketplace_membership ? "Active" : "None"}
            label="Marketplace membership"
          />
          <StatCard
            icon={BadgeCheck}
            tone={my.can_post_property ? "green" : "violet"}
            value={my.can_post_property ? "Yes" : "No"}
            label="Can post another property"
          />
        </div>
      )}

      {my && !my.can_post_property && (
        <div className="hm-alert hm-alert--info" style={{ marginBottom: 20 }}>
          Your free listing limit has been reached. Choose a membership plan to continue posting properties.
        </div>
      )}
      {my && my.free_used >= FREE_LISTING_LIMIT && my.can_post_property && (
        <div className="hm-alert hm-alert--info" style={{ marginBottom: 20 }}>
          Your {FREE_LISTING_LIMIT} free property listings have been used.
        </div>
      )}

      {paymentsDisabled && <PaymentsUnavailableNotice style={{ marginBottom: 20 }} />}

      {error && (
        <div className="hm-alert hm-alert--error" style={{ marginBottom: 20 }} role="alert">
          {error}
        </div>
      )}

      {status === "loading" ? (
        <CardSkeletonGrid count={4} />
      ) : status === "error" ? (
        <ErrorState message={error} onRetry={load} />
      ) : plans.length === 0 ? (
        <EmptyState
          icon={Crown}
          title="No membership plans available"
          message="Membership plans are being set up. Please check back soon."
        />
      ) : (
        <div className="mem-grid">
          {plans.map((plan) => {
            const active = activePlanIds.has(plan.id);
            return (
              <article className={`mem-card${active ? " mem-card--active" : ""}`} key={plan.id}>
                {active && <span className="mem-badge">Current plan</span>}
                <div className="mem-icon"><Crown size={22} /></div>
                <h3>{plan.name}</h3>
                <p className="mem-desc">{plan.description}</p>
                <ServiceChips plan={plan} />
                <div className="mem-price">
                  {inr(plan.price)}
                  <span>
                    {" "}/ {Number(plan.duration_months) === 1 ? "month" : `${plan.duration_months} months`}
                  </span>
                </div>
                <ul className="mem-features">
                  {plan.covers_marketplace && (
                    <li><Check size={15} /> Unlimited additional property listings</li>
                  )}
                  {plan.covers_verification && (
                    <li><Check size={15} /> {plan.verification_benefit_note || "Property Verification access"}</li>
                  )}
                  {plan.covers_protection && (
                    <li><Check size={15} /> {plan.protection_benefit_note || "Property Protection access"}</li>
                  )}
                </ul>
                <button
                  className={`hm-btn hm-btn--block${active ? " hm-btn--ghost" : ""}`}
                  onClick={() => selectPlan(plan)}
                  disabled={paymentsDisabled || selecting === plan.id}
                >
                  {paymentsDisabled ? (
                    "Payments unavailable"
                  ) : selecting === plan.id ? (
                    <><span className="hm-spinner" /> Starting checkout…</>
                  ) : active ? (
                    <>Renew plan <ArrowRight size={16} /></>
                  ) : (
                    <>Select plan <ArrowRight size={16} /></>
                  )}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}

export default Memberships;
