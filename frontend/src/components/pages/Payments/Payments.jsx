import { useCallback, useEffect, useMemo, useState } from "react";
import { CreditCard, RefreshCw } from "lucide-react";

import "./Payments.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader, StatCard } from "../../ui/Card";
import Badge from "../../ui/Badge";
import { ListSkeleton, EmptyState, ErrorState } from "../../ui/States";

import { getMyPayments } from "../../../api/paymentApi";
import { asList, formatDateTime, formatMoney } from "../../../utils/format";

// Refund state reported by the backend (payments.PaymentRefund).
const REFUND_LABELS = {
  requested: "Refund requested",
  pending: "Refund in progress",
  processed: "Refunded",
  failed: "Refund failed - our team will retry",
};

const inr = formatMoney;
const fmt = (v) => formatDateTime(v);

/**
 * Payment history — GET /api/payments/mine/ (read-only, server-scoped to
 * request.user; no signatures/secrets are ever returned). Every value
 * shown here is what the backend recorded after verifying with the
 * provider - the frontend does not compute payment outcomes.
 */
function Payments({ navigateTo }) {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      setRows(asList(await getMyPayments()));
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load your payments.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const totals = useMemo(() => {
    const captured = rows.filter((r) => r.status === "captured");
    const paid = captured.reduce((s, r) => s + Number(r.amount || 0), 0);
    return {
      count: rows.length,
      captured: captured.length,
      paid,
      failed: rows.filter((r) => r.status === "failed").length,
    };
  }, [rows]);

  return (
    <AppShell active="payments" navigateTo={navigateTo} title="Payments">
      <PageHeader
        title="Payments"
        subtitle="Every payment attempt recorded by the server."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      {status === "ready" && rows.length > 0 && (
        <div className="ap-grid ap-grid--3" style={{ marginBottom: 24 }}>
          <StatCard icon={CreditCard} tone="blue" value={totals.count} label="Total transactions" />
          <StatCard icon={CreditCard} tone="green" value={inr(totals.paid)} label="Total captured" />
          <StatCard icon={CreditCard} tone="amber" value={totals.failed} label="Failed attempts" />
        </div>
      )}

      <Card>
        {status === "loading" ? (
          <ListSkeleton rows={5} />
        ) : status === "error" ? (
          <ErrorState message={error} onRetry={load} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="No payments yet"
            message="Payments appear here after you check out a security plan."
            action={
              <button className="hm-btn" onClick={() => navigateTo("security-plans")}>
                Browse security plans
              </button>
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
                  <th>Method</th>
                  <th>Status</th>
                  <th>When</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }}>{r.order_id}</td>
                    <td>{r.plan_name || (r.kind === "membership" ? "Membership" : "Security plan")}</td>
                    <td>{inr(r.amount, r.currency)}</td>
                    <td style={{ textTransform: "capitalize" }}>
                      {r.provider} · {r.mode}
                    </td>
                    <td>
                      <Badge status={r.status} />
                      {r.status === "failed" && r.error_reason ? (
                        <div className="pm-reason">{r.error_reason}</div>
                      ) : null}
                      {r.refund_status ? (
                        <div className="pm-reason">{REFUND_LABELS[r.refund_status] || "Refund"}</div>
                      ) : null}
                    </td>
                    <td>{fmt(r.captured_at || r.created_at)}</td>
                    <td>
                      <button
                        className="au-link-btn"
                        onClick={() => navigateTo(r.kind === "membership" ? "memberships" : "orders")}
                      >
                        {r.kind === "membership" ? "View membership" : "View order"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </AppShell>
  );
}

export default Payments;
