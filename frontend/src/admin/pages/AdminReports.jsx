import { useState } from "react";
import { Building2, CreditCard, Download, RefreshCw, RotateCcw, Users } from "lucide-react";

import Card, { PageHeader, StatCard } from "../../components/ui/Card";
import { ErrorState, StatSkeleton } from "../../components/ui/States";
import { errorMessageFrom } from "../../utils/apiErrors";
import { getReport, reportExportUrl } from "../adminApi";
import { AdminTable, Alert, Bars, Tabs } from "../components";
import { date, humanize, money, moneyMap } from "../format";
import { propertyTypeLabel } from "../../constants/finder";
import useAdminQuery from "../useAdminQuery";

const isoDaysAgo = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
};

const PRESETS = [
  { key: "7", label: "7 days", days: 6 },
  { key: "30", label: "30 days", days: 29 },
  { key: "90", label: "90 days", days: 89 },
  { key: "365", label: "12 months", days: 364 },
];

const METRICS = [
  { key: "signups", label: "New users" },
  { key: "listings", label: "New listings" },
  { key: "payments", label: "Captured payments" },
  { key: "revenue", label: "Revenue (₹)", money: true },
  { key: "enquiries", label: "Enquiries" },
];

export default function AdminReports() {
  const [range, setRange] = useState({ from: isoDaysAgo(29), to: isoDaysAgo(0), preset: "30" });
  const [metric, setMetric] = useState("signups");
  const [showTable, setShowTable] = useState(false);
  const [exportError, setExportError] = useState("");
  const params = { from: range.from, to: range.to };
  const query = useAdminQuery(() => getReport(params), `${range.from}:${range.to}`);
  const r = query.data;

  const exportCsv = async () => {
    setExportError("");
    try {
      const url = await reportExportUrl(params);
      const a = document.createElement("a");
      a.href = url;
      a.download = `homlyo-report-${range.from}-to-${range.to}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setExportError(errorMessageFrom(err, "Export failed."));
    }
  };

  const m = METRICS.find((x) => x.key === metric);

  return (
    <>
      <PageHeader
        title="Reports and analytics"
        subtitle="Growth, marketplace activity and revenue for any period up to 12 months."
        actions={
          <>
            <button className="hm-btn hm-btn--ghost" onClick={query.reload}>
              <RefreshCw size={15} /> Refresh
            </button>
            <button className="hm-btn" onClick={exportCsv} disabled={!r}>
              <Download size={15} /> Export CSV
            </button>
          </>
        }
      />

      {/* Filters: one row above the charts. */}
      <div className="adm-toolbar">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            className={`hm-btn${range.preset === p.key ? "" : " hm-btn--ghost"}`}
            aria-pressed={range.preset === p.key}
            onClick={() => setRange({ from: isoDaysAgo(p.days), to: isoDaysAgo(0), preset: p.key })}
          >
            {p.label}
          </button>
        ))}
        <input
          className="hm-input"
          type="date"
          aria-label="From date"
          value={range.from}
          max={range.to}
          onChange={(e) => e.target.value && setRange((x) => ({ ...x, from: e.target.value, preset: "" }))}
        />
        <input
          className="hm-input"
          type="date"
          aria-label="To date"
          value={range.to}
          min={range.from}
          onChange={(e) => e.target.value && setRange((x) => ({ ...x, to: e.target.value, preset: "" }))}
        />
      </div>

      <Alert>{exportError}</Alert>
      {query.status === "error" && <ErrorState message={errorMessageFrom(query.error)} onRetry={query.reload} />}
      {!r && query.status === "loading" && <StatSkeleton count={4} />}

      {r && (
        <>
          <div className="ap-grid ap-grid--stats">
            <StatCard icon={Users} value={r.totals.signups} label="New users" />
            <StatCard icon={Building2} tone="green" value={r.totals.listings} label="New listings" />
            <StatCard icon={CreditCard} tone="violet" value={moneyMap(r.totals.revenue)} label={`Revenue · ${r.totals.payments} payments`} />
            <StatCard icon={RotateCcw} tone="amber" value={moneyMap(r.totals.refunds)} label={`Refunded · ${r.totals.refund_count} refunds`} />
          </div>

          <Card
            style={{ marginTop: 24 }}
            title={`${m.label} per day · ${date(r.from)} – ${date(r.to)}`}
            action={
              <button className="ap-card__link" onClick={() => setShowTable((v) => !v)}>
                {showTable ? "Show chart" : "Show table"}
              </button>
            }
          >
            <Tabs
              active={metric}
              onChange={setMetric}
              tabs={METRICS.map((x) => ({ key: x.key, label: x.label }))}
            />
            {showTable ? (
              <AdminTable
                caption={`${m.label} per day`}
                rowKey="date"
                rows={r.series}
                columns={[
                  { key: "date", label: "Date", render: (row) => date(row.date) },
                  ...METRICS.map((x) => ({
                    key: x.key,
                    label: x.label,
                    className: "adm-num",
                    render: (row) => (x.money ? money(row[x.key]) : row[x.key]),
                  })),
                ]}
              />
            ) : (
              <DailyBars series={r.series} metric={m} />
            )}
          </Card>

          <div className="ap-grid ap-grid--2" style={{ marginTop: 24 }}>
            <Card title="Listings by city (top 10)">
              <Bars rows={r.breakdowns.listings_by_city.map((x) => ({ label: x.city, count: x.count }))} />
            </Card>
            <Card title="Listings by property type">
              <Bars rows={r.breakdowns.listings_by_type.map((x) => ({ label: propertyTypeLabel(x.property_type) || humanize(x.property_type), count: x.count }))} />
            </Card>
            <Card title="Enquiries by interest">
              <Bars rows={r.breakdowns.enquiries_by_interest.map((x) => ({ label: x.interest, count: x.count }))} />
            </Card>
            <Card title="Verification and revenue">
              <Bars
                rows={[
                  { label: "Approved in period", count: r.breakdowns.verification_outcomes.approved },
                  { label: "Listed, awaiting review", count: r.breakdowns.verification_outcomes.awaiting },
                  { label: "Listed, currently rejected", count: r.breakdowns.verification_outcomes.currently_rejected },
                ]}
              />
              <p className="adm-note" style={{ marginTop: 14 }}>
                Protection orders: <strong>{moneyMap(r.breakdowns.revenue_by_kind.security_order)}</strong> ·
                Memberships: <strong>{moneyMap(r.breakdowns.revenue_by_kind.membership)}</strong>
              </p>
            </Card>
          </div>
        </>
      )}
    </>
  );
}

/**
 * One series at a time (the card title names it, so no legend), single
 * brand hue, bars anchored to the baseline with rounded data-ends and a
 * 2px gap. Each day is a full-height hit target with a hover/focus
 * tooltip; the table view above is the accessible alternative.
 */
function DailyBars({ series, metric }) {
  const [hover, setHover] = useState(null);
  const values = series.map((d) => Number(d[metric.key]) || 0);
  const max = Math.max(1, ...values);
  const fmt = (v) => (metric.money ? money(v) : v);
  const active = hover != null ? series[hover] : null;

  return (
    <div className="adm-chart">
      <div className="adm-chart__readout" aria-live="polite">
        {active ? (
          <>
            <strong>{fmt(active[metric.key])}</strong> <span>{date(active.date)}</span>
          </>
        ) : (
          <span>Peak {fmt(Math.max(0, ...values))} · hover a day for details</span>
        )}
      </div>
      <div className="adm-spark" role="img" aria-label={`${metric.label} per day`} onMouseLeave={() => setHover(null)}>
        {series.map((d, i) => (
          <button
            type="button"
            key={d.date}
            className={`adm-spark__col${hover === i ? " is-active" : ""}`}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            aria-label={`${date(d.date)}: ${fmt(d[metric.key])}`}
          >
            <span
              className="adm-spark__fill"
              style={{ height: values[i] ? `${Math.max(2, (values[i] / max) * 100)}%` : 0 }}
            />
          </button>
        ))}
      </div>
      <div className="adm-spark__axis">
        <span>{date(series[0]?.date)}</span>
        <span>{date(series[series.length - 1]?.date)}</span>
      </div>
    </div>
  );
}
