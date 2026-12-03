import { useCallback, useEffect, useState } from "react";
import "../Payment/Payment.css";

import {
  getMembershipCheckout,
  initiateMembershipPayment,
  payMembershipCheckout,
  verifyMembershipPayment,
} from "../../../api/membershipApi";
import { isSandboxSession, openRazorpayCheckout } from "../../../api/gatewayCheckout";
import { useAuth } from "../../../auth/AuthContext";
import PaymentModeBanner from "../Payment/PaymentModeBanner";
import {
  arePaymentsDisabled,
  getPaymentConfig,
  PAYMENTS_UNAVAILABLE_MESSAGE,
} from "../../../api/paymentApi";
import { safeSessionGet, safeSessionSet, safeSessionRemove, parseJSON } from "../../../utils/storage";
import { IconCheckCircle, IconArrowRight } from "../../home/icons";

/**
 * Membership checkout payment. Mirrors the Property Protection Payment
 * screen: sandbox buttons with the mock provider, the gateway window with a
 * live provider. Both run the shared server-side pipeline
 * (payments.services); the membership is never marked active until the
 * backend confirms.
 */
const MembershipPayment = ({ navigateTo }) => {
  const { user } = useAuth();
  const [checkout, setCheckout] = useState(null);
  const [session, setSession] = useState(null);
  const [notice, setNotice] = useState("");
  const [config, setConfig] = useState(null); // active provider (public values)
  // loading | ready | processing | success | failed | error | disabled
  const [phase, setPhase] = useState("loading");
  const [error, setError] = useState("");
  const [action, setAction] = useState(null);

  const money = (amt) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(Number(amt || 0));

  const load = useCallback(async () => {
    setPhase("loading");
    setError("");
    try {
      const stored = parseJSON(safeSessionGet("homlyo_pending_membership_checkout"));
      if (!stored?.checkout_id) {
        setError("No pending membership checkout was found. Please choose a plan again.");
        setPhase("error");
        return;
      }
      // Known before any pay button is shown: with payments switched off
      // there is no sandbox or gateway checkout at all.
      const [cfg, latest] = await Promise.all([
        getPaymentConfig().catch(() => null),
        getMembershipCheckout(stored.checkout_id),
      ]);
      setConfig(cfg);
      setCheckout(latest);
      if (latest.status !== "paid" && arePaymentsDisabled(cfg)) {
        setPhase("disabled");
        return;
      }
      if (latest.status !== "paid") {
        try {
          setSession(await initiateMembershipPayment(latest.checkout_id));
        } catch {
          // Non-fatal: the sandbox endpoint / gateway button initiates again.
        }
      }
      setPhase(latest.status === "paid" ? "success" : "ready");
    } catch (err) {
      setError(err?.message || "Unable to load checkout details.");
      setPhase("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runPayment = async (simulate) => {
    if (!checkout?.checkout_id) return;
    setAction(simulate);
    setPhase("processing");
    setError("");
    try {
      const res = await payMembershipCheckout(checkout.checkout_id, simulate);
      const updated = res?.checkout || res;
      setCheckout(updated);
      if (updated?.status === "paid") {
        safeSessionSet("homlyo_membership_success", JSON.stringify(updated));
        safeSessionRemove("homlyo_pending_membership_checkout");
        setPhase("success");
      } else {
        setPhase("failed");
        setError("The server did not confirm this payment.");
      }
    } catch (err) {
      setPhase("failed");
      setError(err?.message || "Payment could not be verified. No amount was charged - you can retry.");
    } finally {
      setAction(null);
    }
  };


  // Live gateway: open the provider window, then let the SERVER verify.
  const runGatewayPayment = async () => {
    if (!checkout?.checkout_id) return;
    setAction("gateway");
    setPhase("processing");
    setError("");
    setNotice("");
    try {
      const s = session && !isSandboxSession(session) ? session : await initiateMembershipPayment(checkout?.checkout_id);
      setSession(s);
      const result = await openRazorpayCheckout(s, {
        name: "HOMLYO",
        description: checkout?.plan?.name || "HOMLYO membership",
        prefill: { name: user?.name || "", email: user?.email || "" },
      });
      const res = await verifyMembershipPayment(checkout?.checkout_id, result);
      const updated = res?.checkout || res;
      setCheckout(updated);
      if (updated?.status === "paid") {
        safeSessionSet("homlyo_membership_success", JSON.stringify(updated));
        safeSessionRemove("homlyo_pending_membership_checkout");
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
          <h2>Checkout unavailable</h2>
          <p>{error}</p>
          <button className="hm-btn" onClick={() => navigateTo("memberships")}>
            Back to memberships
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
            Online payments are switched off for now, so this membership can't be paid yet.
            Nothing has been charged. Please try again later.
          </p>
          <button className="hm-btn" onClick={() => navigateTo("memberships")}>
            Back to memberships
          </button>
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
          <h2>Membership active</h2>
          <p>The server verified your payment and activated your membership.</p>
          <dl className="pay-facts">
            <div><dt>Checkout ID</dt><dd>{checkout?.checkout_id}</dd></div>
            <div><dt>Plan</dt><dd>{checkout?.plan?.name}</dd></div>
            <div><dt>Amount</dt><dd>{money(checkout?.amount)}</dd></div>
            <div><dt>Status</dt><dd className="pay-badge pay-badge--ok">Paid</dd></div>
          </dl>
          <div className="pay-actions">
            <button className="hm-btn" onClick={() => navigateTo("memberships")}>
              View memberships <IconArrowRight width={16} height={16} />
            </button>
            <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("add-property")}>
              Post a property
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
          <button className="pay-back" onClick={() => navigateTo("memberships")}>
            ← Memberships
          </button>
          <div>
            <span className="hm-eyebrow">Secure checkout</span>
            <h1>Complete your membership payment</h1>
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
                  `Pay ${money(checkout?.amount)}`
                )}
              </button>
              
              <p className="pay-secure-note">
                🔒 Payment details are entered in the gateway's own secure window.
                The server verifies the payment signature and amount before
                activating anything.
              </p>
            </section>
          )}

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
              disabled={busy}
            >
              {busy && action === "success" ? (
                <><span className="hm-spinner" /> Verifying with server…</>
              ) : (
                `Pay ${money(checkout?.amount)} — simulate success`
              )}
            </button>

            <button
              className="hm-btn hm-btn--lg hm-btn--block hm-btn--ghost"
              onClick={() => runPayment("failure")}
              disabled={busy}
              style={{ marginTop: 10 }}
            >
              {busy && action === "failure" ? <><span className="hm-spinner" /> Processing…</> : "Simulate failed payment"}
            </button>

            <p className="pay-secure-note">
              🔒 The server generates and verifies the payment signature before activating your membership.
            </p>
          </section>
          )}

          <aside className="pay-card pay-summary">
            <h2 className="pay-card__title">Checkout summary</h2>
            <dl className="pay-facts">
              <div><dt>Checkout ID</dt><dd>{checkout?.checkout_id}</dd></div>
              <div><dt>Plan</dt><dd>{checkout?.plan?.name}</dd></div>
              <div><dt>Amount</dt><dd>{money(checkout?.amount)}</dd></div>
              <div>
                <dt>Status</dt>
                <dd>
                  <span
                    className={`pay-badge pay-badge--${
                      checkout?.status === "paid" ? "ok" : checkout?.status === "payment_failed" ? "err" : "pending"
                    }`}
                  >
                    {checkout?.status || "created"}
                  </span>
                </dd>
              </div>
            </dl>
            <div className="pay-total">
              <span>Total</span>
              <strong>{money(checkout?.amount)}</strong>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

export default MembershipPayment;
