import { useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle, ArrowRight, Home } from "lucide-react";

import "./PaymentSuccess.css";

import { getPaymentStatus } from "../../../api/paymentApi";
import {
  safeSessionGet,
  safeSessionRemove,
  parseJSON,
} from "../../../utils/storage";
import { formatINR } from "../../../utils/format";

const inr = formatINR;

/**
 * Payment result screen.
 *
 * The frontend NEVER decides that a payment succeeded. We only read an
 * order reference from session storage, then ask the backend for the
 * authoritative payment status and render accordingly.
 */
const PaymentSuccess = ({ navigateTo }) => {
  const [order, setOrder] = useState(null);
  const [phase, setPhase] = useState("checking"); // checking | paid | unpaid | error

  useEffect(() => {
    const stored = parseJSON(safeSessionGet("homlyo_payment_success"));
    const orderId = stored?.order_id;
    if (!orderId) {
      setPhase("error");
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const latest = await getPaymentStatus(orderId);
        if (cancelled) return;
        setOrder(latest);
        setPhase(latest?.payment_status === "paid" ? "paid" : "unpaid");
      } catch {
        if (!cancelled) setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const go = (page) => {
    safeSessionRemove("homlyo_payment_success");
    navigateTo(page);
  };

  return (
    <div className="ps-page">
      <div className="ps-card">
        {phase === "checking" && (
          <>
            <span className="ps-icon ps-icon--wait">
              <span className="hm-spinner" style={{ fontSize: 26 }} />
            </span>
            <h1>Confirming your payment…</h1>
            <p>Please wait while we verify the payment with our servers.</p>
          </>
        )}

        {phase === "paid" && (
          <>
            <span className="ps-icon ps-icon--ok">
              <CheckCircle2 size={34} />
            </span>
            <span className="ps-label">Payment completed</span>
            <h1>Payment successful!</h1>
            <p>
              Your security plan is now active and your property is protected. A
              receipt has been emailed to you.
            </p>

            {order && (
              <dl className="ps-details">
                <div><dt>Order ID</dt><dd>{order.order_id}</dd></div>
                <div><dt>Payment ID</dt><dd>{order.payment_id || "—"}</dd></div>
                <div><dt>Amount paid</dt><dd>{inr(order.amount)}</dd></div>
                <div><dt>Coverage</dt><dd>{order.start_date || "—"} – {order.end_date || "—"}</dd></div>
                <div><dt>Status</dt><dd className="ps-paid">✓ Paid</dd></div>
              </dl>
            )}

            <div className="ps-actions">
              <button className="hm-btn hm-btn--lg" onClick={() => go("orders")}>
                View my orders <ArrowRight size={16} />
              </button>
              <button className="hm-btn hm-btn--lg hm-btn--ghost" onClick={() => go("dashboard")}>
                <Home size={16} /> Dashboard
              </button>
            </div>
          </>
        )}

        {(phase === "unpaid" || phase === "error") && (
          <>
            <span className="ps-icon ps-icon--warn">
              <AlertTriangle size={32} />
            </span>
            <span className="ps-label ps-label--warn">Payment not confirmed</span>
            <h1>We couldn&apos;t confirm this payment</h1>
            <p>
              {phase === "error"
                ? "We were unable to verify the payment. If you were charged it will be reconciled automatically."
                : "This order is not marked as paid. You can try the payment again from your orders."}
            </p>
            <div className="ps-actions">
              <button className="hm-btn hm-btn--lg" onClick={() => go("orders")}>
                Go to my orders
              </button>
              <button className="hm-btn hm-btn--lg hm-btn--ghost" onClick={() => go("dashboard")}>
                Back to dashboard
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default PaymentSuccess;
