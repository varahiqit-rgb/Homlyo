import { useState } from "react";
import { RefreshCw, RotateCcw, Search } from "lucide-react";

import Card, { PageHeader } from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import { ErrorState, ListSkeleton } from "../../components/ui/States";
import { errorMessageFrom } from "../../utils/apiErrors";
import { createRefund, getTransaction, listRefunds, listTransactions } from "../adminApi";
import { AdminTable, Alert, Drawer, KeyValues, ListBody, Pagination, Tabs } from "../components";
import { dateTime, humanize, money, moneyMap } from "../format";
import useAdminQuery from "../useAdminQuery";

const STATUSES = ["created", "pending", "authorized", "captured", "failed", "cancelled", "refunded"];

export default function AdminPayments() {
  const [tab, setTab] = useState("transactions");
  return (
    <>
      <PageHeader
        title="Payments and transactions"
        subtitle="Gateway transactions for protection orders and memberships, and refunds."
      />
      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { key: "transactions", label: "Transactions" },
          { key: "refunds", label: "Refunds" },
        ]}
      />
      {tab === "transactions" ? <Transactions /> : <Refunds />}
    </>
  );
}

function Transactions() {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ q: "", status: "", kind: "", mode: "", from: "", to: "", page: 1 });
  const [selectedId, setSelectedId] = useState(null);
  const query = useAdminQuery(() => listTransactions(filters), JSON.stringify(filters));
  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: 1 }));
  const summary = query.data?.summary;

  return (
    <Card>
      <form
        className="adm-toolbar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setFilter("q", search.trim());
        }}
      >
        <input
          className="hm-input adm-search"
          type="search"
          placeholder="Reference, gateway id or customer e-mail"
          aria-label="Search transactions"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="hm-select" aria-label="Status" value={filters.status} onChange={(e) => setFilter("status", e.target.value)}>
          <option value="">Any status</option>
          {STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </select>
        <select className="hm-select" aria-label="Type" value={filters.kind} onChange={(e) => setFilter("kind", e.target.value)}>
          <option value="">All types</option>
          <option value="security_order">Protection orders</option>
          <option value="membership">Memberships</option>
        </select>
        <select className="hm-select" aria-label="Mode" value={filters.mode} onChange={(e) => setFilter("mode", e.target.value)}>
          <option value="">Test and live</option>
          <option value="live">Live</option>
          <option value="test">Test</option>
        </select>
        <input className="hm-input" type="date" aria-label="From date" value={filters.from} onChange={(e) => setFilter("from", e.target.value)} />
        <input className="hm-input" type="date" aria-label="To date" value={filters.to} onChange={(e) => setFilter("to", e.target.value)} />
        <button className="hm-btn" type="submit"><Search size={15} /> Search</button>
        <button type="button" className="hm-btn hm-btn--ghost" onClick={query.reload} aria-label="Refresh">
          <RefreshCw size={15} />
        </button>
      </form>

      {summary && (
        <p className="adm-note" style={{ marginTop: 0, marginBottom: 12 }}>
          Captured in this view: <strong>{summary.captured_count}</strong> payments ·{" "}
          <strong>{moneyMap(summary.captured_amount)}</strong>
        </p>
      )}

      <ListBody query={query} empty={{ title: "No transactions match these filters" }}>
        {(rows) => (
          <>
            <AdminTable
              caption="Transactions"
              rows={rows}
              onRowClick={(t) => setSelectedId(t.id)}
              columns={[
                {
                  key: "reference",
                  label: "Reference",
                  render: (t) => (
                    <>
                      <span className="adm-cell-main adm-mono">{t.reference}</span>
                      <span className="adm-cell-sub">{t.kind === "membership" ? "Membership" : "Protection order"}</span>
                    </>
                  ),
                },
                { key: "user", label: "Customer", hideSm: true, render: (t) => t.user?.email },
                { key: "amount", label: "Amount", className: "adm-num", render: (t) => money(t.amount, t.currency) },
                {
                  key: "status",
                  label: "Status",
                  render: (t) => (
                    <>
                      <Badge status={t.status} />
                      {t.refund_status && <span className="adm-cell-sub">Refund: {humanize(t.refund_status)}</span>}
                    </>
                  ),
                },
                { key: "mode", label: "Mode", hideSm: true, render: (t) => <Badge status={t.mode === "live" ? "active" : "neutral"}>{t.mode}</Badge> },
                { key: "created_at", label: "Created", hideSm: true, render: (t) => dateTime(t.created_at) },
              ]}
            />
            <Pagination page={filters.page} count={query.data?.count} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
          </>
        )}
      </ListBody>

      {selectedId && (
        <TransactionDrawer id={selectedId} onClose={() => setSelectedId(null)} onChanged={query.reload} />
      )}
    </Card>
  );
}

function TransactionDrawer({ id, onClose, onChanged }) {
  const detail = useAdminQuery(() => getTransaction(id), `txn-${id}`);
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ tone: "", text: "" });
  const t = detail.data;
  const activeRefund = t?.refunds?.find((r) => r.status !== "failed");
  const canRefund = t && t.status === "captured" && !activeRefund;

  const refund = async () => {
    setBusy(true);
    setMsg({ tone: "", text: "" });
    try {
      const result = await createRefund(t.reference, reason.trim());
      setMsg({ tone: "success", text: `Refund ${humanize(result.status).toLowerCase()}.` });
      detail.reload();
      onChanged();
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err, "The refund could not be issued.") });
      detail.reload(); // e.g. refunded elsewhere meanwhile: show the current refunds
    } finally {
      setBusy(false);
      setConfirm(false);
      setReason("");
    }
  };

  return (
    <Drawer open title={t?.reference || "Transaction"} subtitle={t?.user?.email} onClose={onClose}>
      {detail.status === "loading" && !t && <ListSkeleton rows={4} />}
      {detail.status === "error" && <ErrorState message={errorMessageFrom(detail.error)} onRetry={detail.reload} />}
      {t && (
        <>
          <Alert tone={msg.tone || "info"}>{msg.text}</Alert>
          <section>
            <h3 className="adm-section-title">Payment</h3>
            <KeyValues
              items={[
                ["Amount", money(t.amount, t.currency)],
                ["Status", <Badge key="s" status={t.status} />],
                ["Type", t.kind === "membership" ? "Membership" : "Protection order"],
                ["Customer", `${t.user?.name || ""} ${t.user?.email || ""}`.trim()],
                ["Gateway", `${t.provider} (${t.mode})`],
                ["Gateway order id", <span key="o" className="adm-mono">{t.provider_order_id || "—"}</span>],
                ["Gateway payment id", <span key="p" className="adm-mono">{t.provider_payment_id || "—"}</span>],
                ["Failure reason", t.error_reason || "—"],
                ["Created", dateTime(t.created_at)],
                ["Captured", dateTime(t.captured_at)],
              ]}
            />
          </section>
          <section>
            <h3 className="adm-section-title">Refunds</h3>
            {!t.refunds.length && <p className="adm-note">No refunds for this payment.</p>}
            {t.refunds.map((r) => (
              <KeyValues
                key={r.id}
                items={[
                  ["Refund", <Badge key="s" status={r.status} />],
                  ["Amount", money(r.amount, r.currency)],
                  ["Reason", r.reason || "—"],
                  ["Requested by", r.requested_by || "—"],
                  ["Gateway error", r.error_reason || "—"],
                  ["Requested", dateTime(r.created_at)],
                  ["Processed", dateTime(r.processed_at)],
                ]}
              />
            ))}
            <div className="adm-actions" style={{ marginTop: 12 }}>
              <button className="hm-btn hm-btn--danger" disabled={!canRefund || busy} onClick={() => setConfirm(true)}>
                <RotateCcw size={15} /> Issue full refund
              </button>
            </div>
            <p className="adm-note">
              Full refunds only. The plan or membership is cancelled when the refund is accepted.
              {!canRefund && t.status === "captured" && activeRefund && " A refund is already in progress or processed."}
            </p>
          </section>
        </>
      )}
      <ConfirmDialog
        open={confirm}
        title="Issue a full refund?"
        message={t ? `${money(t.amount, t.currency)} will be returned to the customer through ${t.provider}.` : ""}
        requireReason
        reason={reason}
        onReasonChange={setReason}
        destructive
        confirmLabel="Refund"
        busy={busy}
        onConfirm={refund}
        onClose={() => !busy && setConfirm(false)}
      />
    </Drawer>
  );
}

function Refunds() {
  const [page, setPage] = useState(1);
  const query = useAdminQuery(() => listRefunds({ page }), `refunds-${page}`);
  return (
    <Card
      action={
        <button className="hm-btn hm-btn--ghost" onClick={query.reload}>
          <RefreshCw size={15} /> Refresh
        </button>
      }
      title="All refunds"
    >
      <ListBody query={query} empty={{ title: "No refunds yet" }}>
        {(rows) => (
          <>
            <AdminTable
              caption="Refunds"
              rows={rows}
              columns={[
                { key: "reference", label: "Reference", render: (r) => <span className="adm-mono">{r.reference}</span> },
                { key: "amount", label: "Amount", className: "adm-num", render: (r) => money(r.amount, r.currency) },
                { key: "status", label: "Status", render: (r) => <Badge status={r.status} /> },
                { key: "reason", label: "Reason", hideSm: true, render: (r) => r.reason || "—" },
                { key: "requested_by", label: "By", hideSm: true, render: (r) => r.requested_by || "—" },
                { key: "created_at", label: "Requested", hideSm: true, render: (r) => dateTime(r.created_at) },
              ]}
            />
            <Pagination page={page} count={query.data?.count} onChange={setPage} />
          </>
        )}
      </ListBody>
    </Card>
  );
}
