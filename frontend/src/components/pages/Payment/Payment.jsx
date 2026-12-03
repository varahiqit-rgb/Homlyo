import { useCallback, useEffect, useState } from "react";
import "./Payment.css";

import {
  getPaymentOrder,
  initiatePayment,
  sandboxPay,
  cancelPayment,
  verifyPayment,
  getPaymentConfig,
  arePaymentsDisabled,
  PAYMENTS_UNAVAILABLE_MESSAGE,
} from "../../../api/paymentApi";
import { isSandboxSession, openRazorpayCheckout } from "../../../api/gatewayCheckout";
import { useAuth } from "../../../auth/AuthContext";
import PaymentModeBanner from "./PaymentModeBanner";
import { getPropertyDetails } from "../../../api/propertyApi";
import {
  safeSessionGet,
  safeSessionSet,
  safeSessionRemove,
  parseJSON,
} from "../../../utils/storage";
import { IconCheckCircle, IconArrowRight } from "../../home/icons";

/**
 * Security-order checkout. With the sandbox ("mock") provider it shows the
 * test buttons; with a live gateway (Razorpay) it opens the gateway window
 * and sends the result to /api/payments/orders/<id>/verify/.
 *
 * Every button calls the REAL, secured backend payment APIs. The backend
 * runs the full pipeline (provider order -> transaction -> signature
 * generate + verify -> amount check -> capture -> order update -> receipt
 * email). The frontend NEVER decides that a payment succeeded - it only
 * displays the status the server returns and re-reads it afterwards.
 */
const Payment = ({ navigateTo }) => {
  const { user } = useAuth();
  const [order, setOrder] = useState(null);
  const [notice, setNotice] = useState("");
  const [config, setConfig] = useState(null); // active provider (public values)
  const [property, setProperty] = useState(null);
  const [session, setSession] = useState(null); // initiate() response

  // loading | ready | processing | success | failed | error | disabled
  const [phase, setPhase] = useState("loading");
  const [error, setError] = useState("");
  const [action, setAction] = useState(null); // which button is busy

  const money = (amt, currency) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: 0,
    }).format(Number(amt || 0));

  // -- load: order (server truth) + provider session --------------------
  const load = useCallback(async () => {
    setPhase("loading");
    setError("");
    try {
      const stored = parseJSON(safeSessionGet("homlyo_payment_order"));
      if (!stored?.order_id) {
        setError("No pending order was found. Please choose a security plan again.");
        setPhase("error");
        return;
      }

      // Known before any pay button is shown: with payments switched off
      // there is no sandbox or gateway checkout at all.
      const [cfg, latest] = await Promise.all([
        getPaymentConfig().catch(() => null),
        getPaymentOrder(stored.order_id),
      ]);
      setConfig(cfg);
      setOrder(latest);

      if (latest.payment_status === "paid") {
        setPhase("success");
        return;
      }
      if (arePaymentsDisabled(cfg)) {
        setPhase("disabled");
        return;
      }

      // Create / reuse the provider order + pending transaction on the server.
      try {
        const s = await initiatePayment(latest.order_id);
        setSession(s);
      } catch {
        // Non-fatal: the sandbox endpoint initiates again, and the gateway
        // "Pay" button retries initiate itself.
      }

      if (latest.property_id) {
        try {
          setProperty(await getPropertyDetails(latest.property_id));
        } catch {
          /* property card is supplementary */
        }
      }

      setPhase("ready");
    } catch (err) {
      setError(err?.message || "Unable to load payment details.");
      setPhase("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const refreshOrder = async () => {
    try {
      setOrder(await getPaymentOrder(order.order_id));
    } catch {
      /* ignore */
    }
  };

  // -- test actions (all hit the secure backend) -----------------------
  const runPayment = async (simulate) => {
    if (!order?.order_id) return;
    setAction(simulate);
    setPhase("processing");
    setError("");
    try {
      const res = await sandboxPay(order.order_id, simulate);
      const updated = res?.order || res;
      setOrder(updated);

      if (updated?.payment_status === "paid") {
        safeSessionSet("homlyo_payment_success", JSON.stringify(updated));
        safeSessionRemove("homlyo_payment_order");
        setPhase("success");
      } else {
        setPhase("failed");
        setError("The server did not confirm this payment.");
      }
    } catch (err) {
      await refreshOrder();
      setPhase("failed");
      setError(
        err?.message ||
          "Payment could not be verified. No amount was charged - you can retry."
      );
    } finally {
      setAction(null);
    }
  };


  // Live gateway: open the provider window, then let the SERVER verify.
  const runGatewayPayment = async () => {
    if (!order?.order_id) return;
    setAction("gateway");
    setPhase("processing");
    setError("");
    setNotice("");
    try {
      const s = session && !isSandboxSession(session) ? session : await initiatePayment(order?.order_id);
      setSession(s);
      const result = await openRazorpayCheckout(s, {
        name: "HOMLYO",
        description: order?.plan_name || "Property Protection plan",
        prefill: { name: user?.name || "", email: user?.email || "" },
      });
      const res = await verifyPayment(order?.order_id, result);
      const updated = res?.order || res;
      setOrder(updated);
      if (updated?.payment_status === "paid") {
        safeSessionSet("homlyo_payment_success", JSON.stringify(updated));
        safeSessionRemove("homlyo_payment_order");
        setPhase("success");
      } else {
        setPhase("failed");
        setError("The server did not confirm this payment.");
      }
    } catch (err) {
      if (err?.dismissed) {
        setPhase("ready");
        setNotice(err.message);
      } else {
        // The provider order is spent once verification fails; the next
        // attempt must initiate a fresh one.
        setSession(null);
        setPhase("failed");
        setError(err?.message || "Payment could not be verified. You can try again.");
      }
    } finally {
      setAction(null);
    }
  };

  const handleCancel = async () => {
    if (!order?.order_id) {
      navigateTo("security-plans");
      return;
    }
    setAction("cancel");
    try {
      await cancelPayment(order.order_id);
      safeSessionRemove("homlyo_payment_order");
      navigateTo("orders");
    } catch (err) {
      setError(err?.message || "Unable to cancel this order.");
      setAction(null);
    }
  };

  const retry = () => {
    setPhase("ready");
    setError("");
    load();
  };

  // -- render --------------------------------------------------------------
  if (phase === "loading") {
    return (
      <div className="pay-page">
        <div className="pay-loading">
          <span className="hm-spinner" style={{ fontSize: 32 }} />
          <p>Preparing your secure checkout…</p>
        </div>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="pay-page">
        <div className="pay-card pay-state">
          <h2>Payment unavailable</h2>
          <p>{error}</p>
          <button className="hm-btn" onClick={() => navigateTo("security-plans")}>
            Back to security plans
          </button>
        </div>
      </div>
    );
  }

  if (phase === "disabled") {
    return (
      <div className="pay-page">
        <div className="pay-card pay-state">
          <h2>{PAYMENTS_UNAVAILABLE_MESSAGE}</h2>
          <p>
            Online payments are switched off for now, so this order can't be paid yet.
            Nothing has been charged. Please try again later.
          </p>
          <div className="pay-actions">
            <button className="hm-btn" onClick={() => navigateTo("orders")}>
              My orders
            </button>
            <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("security-plans")}>
              Back to security plans
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "success") {
    return (
      <div className="pay-page">
        <div className="pay-card pay-state pay-state--ok">
          <span className="pay-state__icon pay-state__icon--ok">
            <IconCheckCircle width={30} height={30} />
          </span>
          <h2>Payment successful</h2>
          <p>
            The server verified your payment and activated your plan. A receipt
            has been emailed to you.
          </p>
          <dl className="pay-facts">
            <div><dt>Order ID</dt><dd>{order?.order_id}</dd></div>
            <div><dt>Payment ID</dt><dd>{order?.payment_id || "—"}</dd></div>
            <div><dt>Amount</dt><dd>{money(order?.amount, order?.currency)}</dd></div>
            <div><dt>Status</dt><dd className="pay-badge pay-badge--ok">Paid</dd></div>
          </dl>
          <div className="pay-actions">
            <button className="hm-btn" onClick={() => navigateTo("payment-success")}>
              View receipt <IconArrowRight width={16} height={16} />
            </button>
            <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("orders")}>
              My orders
            </button>
          </div>
        </div>
      </div>
    );
  }

  const busy = phase === "processing";
  // Before initiate succeeds, fall back to the provider config.
  const sandbox = isSandboxSession(session || config);

  return (
    <div className="pay-page">
      <div className="pay-wrap">
        <header className="pay-header">
          <button className="pay-back" onClick={() => navigateTo("order-review")}>
            ← Order review
          </button>
          <div>
            <span className="hm-eyebrow">Secure checkout</span>
            <h1>Complete your payment</h1>
          </div>
        </header>

        <PaymentModeBanner session={session || config} />

        <div className="pay-grid">
          {/* ---- Live gateway (provider reported by the backend) ---- */}
          {!sandbox && (
            <section className="pay-card">
              <h2 className="pay-card__title">Pay securely</h2>

              <div className="pay-method">
                <span className="pay-method__icon">💳</span>
                <div>
                  <strong>Cards · UPI · NetBanking · Wallets</strong>
                  <small>Processed by {session?.provider || "the payment gateway"}</small>
                </div>
              </div>

              {(phase === "failed" || notice) && (
                <div className={`hm-alert ${phase === "failed" ? "hm-alert--error" : "hm-alert--info"}`} role="alert">
                  {phase === "failed" ? error || "Payment failed." : notice}
                </div>
              )}

              <button
                className="hm-btn hm-btn--lg hm-btn--block"
                onClick={runGatewayPayment}
                disabled={busy || action === "cancel"}
              >
                {busy && action === "gateway" ? (
                  <><span className="hm-spinner" /> Waiting for payment…</>
                ) : (
                  `Pay ${money(order?.amount, order?.currency)}`
                )}
              </button>
              <button
                className="pay-cancel"
                onClick={handleCancel}
                disabled={busy || action === "cancel"}
              >
                {action === "cancel" ? "Cancelling…" : "Cancel this order"}
              </button>
              <p className="pay-secure-note">
                🔒 Payment details are entered in the gateway's own secure window.
                The server verifies the payment signature and amount before
                activating anything.
              </p>
            </section>
          )}

          {/* ---- Sandbox (mock provider) test controls ---- */}
          {sandbox && (
          <section className="pay-card">
            <h2 className="pay-card__title">Test payment</h2>

            <div className="pay-method">
              <span className="pay-method__icon">💳</span>
              <div>
                <strong>Sandbox card</strong>
                <small>Visa · Mastercard · UPI · RuPay · NetBanking</small>
              </div>
              <span className="pay-method__check">✓</span>
            </div>

            {phase === "failed" && (
              <div className="hm-alert hm-alert--error" role="alert">
                {error || "Payment failed."}
              </div>
            )}

            <button
              className="hm-btn hm-btn--lg hm-btn--block"
              onClick={() => runPayment("success")}
              disabled={busy || action === "cancel"}
            >
              {busy && action === "success" ? (
                <><span className="hm-spinner" /> Verifying with server…</>
              ) : (
                `Pay ${money(order?.amount, order?.currency)} — simulate success`
              )}
            </button>

            <button
              className="hm-btn hm-btn--lg hm-btn--block hm-btn--ghost"
              onClick={() => runPayment("failure")}
              disabled={busy || action === "cancel"}
              style={{ marginTop: 10 }}
            >
              {busy && action === "failure" ? (
                <><span className="hm-spinner" /> Processing…</>
              ) : (
                "Simulate failed payment"
              )}
            </button>

            {phase === "failed" ? (
              <button
                className="hm-btn hm-btn--block hm-btn--ghost"
                onClick={retry}
                disabled={busy}
                style={{ marginTop: 10 }}
              >
                Retry payment
              </button>
            ) : (
              <button
                className="pay-cancel"
                onClick={handleCancel}
                disabled={busy || action === "cancel"}
              >
                {action === "cancel" ? "Cancelling…" : "Cancel this order"}
              </button>
            )}

            <p className="pay-secure-note">
              🔒 The server generates and verifies the payment signature and
              re-checks the amount before capture.
            </p>
          </section>
          )}

          {/* ---- Order summary (server data) ---- */}
          <aside className="pay-card pay-summary">
            <h2 className="pay-card__title">Order summary</h2>

            {property && (
              <div className="pay-prop">
                <span className="pay-prop__icon">🏠</span>
                <div>
                  <strong>{property.title || `Property #${order?.property_id}`}</strong>
                  <span>
                    {property.city
                      ? `${property.city}${property.state ? ", " + property.state : ""}`
                      : property.location || "Property"}
                  </span>
                </div>
              </div>
            )}

            <dl className="pay-facts">
              <div><dt>Order ID</dt><dd>{order?.order_id}</dd></div>
              <div><dt>Plan</dt><dd>{order?.plan_name || "Security plan"}</dd></div>
              <div><dt>Amount</dt><dd>{money(order?.amount, order?.currency)}</dd></div>
              <div><dt>Currency</dt><dd>{order?.currency || "INR"}</dd></div>
              <div>
                <dt>Payment status</dt>
                <dd>
                  <span
                    className={`pay-badge pay-badge--${
                      order?.payment_status === "paid"
                        ? "ok"
                        : order?.payment_status === "failed"
                        ? "err"
                        : "pending"
                    }`}
                  >
                    {order?.payment_status || "pending"}
                  </span>
                </dd>
              </div>
              {session?.provider_order_id && (
                <div>
                  <dt>Provider order</dt>
                  <dd className="pay-mono">{session.provider_order_id}</dd>
                </div>
              )}
            </dl>

            <div className="pay-total">
              <span>Total</span>
              <strong>{money(order?.amount, order?.currency)}</strong>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

export default Payment;
