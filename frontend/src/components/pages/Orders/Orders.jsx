import { useCallback, useEffect, useMemo, useState } from "react";
import { ShoppingBag, RefreshCw, CreditCard, X } from "lucide-react";

import "./Orders.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import Badge from "../../ui/Badge";
import { ListSkeleton, EmptyState, ErrorState } from "../../ui/States";

import { getMyOrders } from "../../../api/orderApi";
import { safeSessionSet } from "../../../utils/storage";
import { asList, formatDate, formatINR } from "../../../utils/format";

const inr = formatINR;

const fmt = (v) => formatDate(v);

/**
 * Orders — the user's security orders from GET /api/security/orders/
 * (already scoped to request.user server-side). Unpaid orders can be
 * resumed: the order is stashed and the Payment screen takes over.
 */
function Orders({ navigateTo }) {
  const [orders, setOrders] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [tab, setTab] = useState("all"); // all | paid | pending
  const [detail, setDetail] = useState(null);

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      setOrders(asList(await getMyOrders()));
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load your orders.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    if (tab === "paid") return orders.filter((o) => o.payment_status === "paid");
    if (tab === "pending")
      return orders.filter((o) => o.payment_status !== "paid" && o.status !== "cancelled");
    return orders;
  }, [orders, tab]);

  const totalPaid = orders
    .filter((o) => o.payment_status === "paid")
    .reduce((s, o) => s + Number(o.amount || 0), 0);

  const resumePayment = (order) => {
    safeSessionSet("homlyo_payment_order", JSON.stringify(order));
    navigateTo("payment");
  };

  return (
    <AppShell active="orders" navigateTo={navigateTo} title="Orders">
      <PageHeader
        title="My orders"
        subtitle={`${orders.length} order${orders.length === 1 ? "" : "s"} · ${inr(totalPaid)} paid`}
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      <Card>
        <div className="or-tabs">
          {["all", "pending", "paid"].map((t) => (
            <button key={t} className={tab === t ? "is-active" : ""} onClick={() => setTab(t)}>
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        <div style={{ marginTop: 16 }}>
          {status === "loading" ? (
            <ListSkeleton rows={5} />
          ) : status === "error" ? (
            <ErrorState message={error} onRetry={load} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title={tab === "all" ? "No orders yet" : `No ${tab} orders`}
              message={tab === "all" ? "Create a security order to protect one of your properties." : undefined}
              action={
                tab === "all" && (
                  <button className="hm-btn" onClick={() => navigateTo("security-plans")}>
                    Browse security plans
                  </button>
                )
              }
            />
          ) : (
            <div className="ap-table-wrap">
              <table className="ap-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Plan</th>
                    <th>Amount</th>
                    <th>Order status</th>
                    <th>Payment</th>
                    <th>Created</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((o) => (
                    <tr key={o.order_id}>
                      <td style={{ fontWeight: 600 }}>
                        <button className="au-link-btn" onClick={() => setDetail(o)}>
                          {o.order_id}
                        </button>
                      </td>
                      <td>{o.plan_name || "Security plan"}</td>
                      <td>{inr(o.amount)}</td>
                      <td><Badge status={o.status} /></td>
                      <td><Badge status={o.payment_status} /></td>
                      <td>{fmt(o.created_at)}</td>
                      <td>
                        {o.payment_status !== "paid" && o.status !== "cancelled" && (
                          <button className="hm-btn hm-btn--ghost" onClick={() => resumePayment(o)}>
                            <CreditCard size={14} /> Pay
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {detail && (
        <div className="ap-modal-scrim" onClick={() => setDetail(null)}>
          <div className="ap-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button className="ap-modal__close" onClick={() => setDetail(null)} aria-label="Close">
              <X size={18} />
            </button>
            <h2>Order {detail.order_id}</h2>
            <dl className="ap-dl" style={{ marginTop: 12 }}>
              <div><dt>Plan</dt><dd>{detail.plan_name || "Security plan"}</dd></div>
              <div><dt>Amount</dt><dd>{inr(detail.amount)}</dd></div>
              <div><dt>Order status</dt><dd><Badge status={detail.status} /></dd></div>
              <div><dt>Payment status</dt><dd><Badge status={detail.payment_status} /></dd></div>
              <div><dt>Payment ID</dt><dd>{detail.payment_id || "—"}</dd></div>
              <div><dt>Property</dt><dd>#{detail.property_id}</dd></div>
              <div><dt>Coverage</dt><dd>{fmt(detail.start_date)} – {fmt(detail.end_date)}</dd></div>
              <div><dt>Created</dt><dd>{fmt(detail.created_at)}</dd></div>
            </dl>
            {detail.payment_status !== "paid" && detail.status !== "cancelled" && (
              <button className="hm-btn hm-btn--block" style={{ marginTop: 16 }} onClick={() => resumePayment(detail)}>
                <CreditCard size={16} /> Complete payment
              </button>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default Orders;
