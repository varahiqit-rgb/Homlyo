import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ShieldCheck, Home, FileText, ArrowRight } from "lucide-react";

import "./OrderReview.css";

import AppShell from "../../ui/AppShell";
import Card from "../../ui/Card";
import Badge from "../../ui/Badge";
import { ErrorState, Skeleton } from "../../ui/States";

import { getSecurityOrder } from "../../../api/orderApi";
import { getPropertyDetails } from "../../../api/propertyApi";
import {
  safeSessionGet,
  safeSessionSet,
  safeSessionRemove,
  parseJSON,
} from "../../../utils/storage";
import { formatDate, formatINR } from "../../../utils/format";

const inr = formatINR;

/**
 * Order Review — step 1 of checkout.
 * Re-fetches the order from the backend (never trusts the stashed copy for
 * money fields) and shows the plan + property. "Continue" hands the order
 * to the Payment screen; it does NOT pay.
 */
function OrderReview({ navigateTo }) {
  const [order, setOrder] = useState(null);
  const [property, setProperty] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    const stashed = parseJSON(safeSessionGet("homlyo_pending_security_order"));
    if (!stashed?.order_id) {
      setError("No pending security order was found. Please choose a plan again.");
      setStatus("error");
      return;
    }
    try {
      const latest = await getSecurityOrder(stashed.order_id);
      setOrder(latest);
      if (latest?.property_id) {
        try {
          setProperty(await getPropertyDetails(latest.property_id));
        } catch {
          setProperty({ id: latest.property_id, title: `Property #${latest.property_id}` });
        }
      }
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load your order.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const cont = () => {
    safeSessionSet("homlyo_payment_order", JSON.stringify(order));
    navigateTo("payment");
  };

  const cancel = () => {
    safeSessionRemove("homlyo_pending_security_order");
    navigateTo("security-plans");
  };

  return (
    <AppShell active="security-plans" navigateTo={navigateTo} title="Order review">
      <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("security-plans")}>
        <ArrowLeft size={16} /> Security plans
      </button>

      <div style={{ marginTop: 16 }}>
        {status === "loading" && (
          <div className="or-grid">
            <Skeleton h={260} r={16} />
            <Skeleton h={320} r={16} />
          </div>
        )}

        {status === "error" && (
          <ErrorState
            message={error}
            onRetry={() => navigateTo("security-plans")}
          />
        )}

        {status === "ready" && order && (
          <div className="or-grid">
            <div className="ap-grid" style={{ gap: 20, alignContent: "start" }}>
              <Card title="Protected property">
                <div className="or-row">
                  <span className="or-row__icon"><Home size={18} /></span>
                  <div>
                    <strong>{property?.title || `Property #${order.property_id}`}</strong>
                    <div className="or-muted">
                      {property?.location ||
                        [property?.city, property?.state].filter(Boolean).join(", ") ||
                        `Property ID #${order.property_id}`}
                    </div>
                  </div>
                </div>
              </Card>

              <Card title="Security plan">
                <div className="or-row">
                  <span className="or-row__icon"><ShieldCheck size={18} /></span>
                  <div>
                    <strong>{order.plan_name || "Security plan"}</strong>
                    <div className="or-muted">{inr(order.amount)}</div>
                  </div>
                </div>
              </Card>

              <Card title="Order information">
                <dl className="ap-dl">
                  <div><dt>Order ID</dt><dd>{order.order_id}</dd></div>
                  <div><dt>Order status</dt><dd><Badge status={order.status} /></dd></div>
                  <div><dt>Payment status</dt><dd><Badge status={order.payment_status} /></dd></div>
                  <div><dt>Created</dt><dd>{formatDate(order.created_at)}</dd></div>
                </dl>
              </Card>
            </div>

            {/* Summary */}
            <Card title="Payment summary" className="or-summary">
              <div className="or-line">
                <span>Security plan</span>
                <strong>{inr(order.amount)}</strong>
              </div>
              <div className="or-line">
                <span>Property</span>
                <strong>#{order.property_id}</strong>
              </div>
              <div className="or-divider" />
              <div className="or-line or-total">
                <span>Total</span>
                <strong>{inr(order.amount)}</strong>
              </div>

              <div className="hm-alert hm-alert--info" style={{ marginTop: 14 }}>
                <FileText size={16} />
                <span>Your plan activates only after the server verifies your payment.</span>
              </div>

              <button className="hm-btn hm-btn--lg hm-btn--block" style={{ marginTop: 16 }} onClick={cont}>
                Continue to payment <ArrowRight size={16} />
              </button>
              <button className="hm-btn hm-btn--ghost hm-btn--block" style={{ marginTop: 10 }} onClick={cancel}>
                Cancel
              </button>
            </Card>
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default OrderReview;
