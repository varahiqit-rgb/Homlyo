import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, Bookmark, CalendarDays, Eye, Inbox, Plus } from "lucide-react";

import { getListingInsights } from "../../api/platformApi";
import AppShell from "../../components/ui/AppShell";
import Card, { PageHeader } from "../../components/ui/Card";
import { EmptyState, ErrorState, ListSkeleton } from "../../components/ui/States";
import { inrWords } from "../tools/calc";
import "./member.css";
import "./insights.css";
import { CountUp } from "../Motion";
import { priceSuffix } from "../../utils/priceUnit";

const fmtDay = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** Listing insights: views, saves, enquiries and visits for the lister's own listings. */
export default function InsightsPage({ navigateTo }) {
  const [s, setS] = useState({ status: "loading", data: null, error: "" });
  const load = useCallback(async () => {
    setS((x) => ({ ...x, status: "loading" }));
    try {
      setS({ status: "ready", data: await getListingInsights(), error: "" });
    } catch (err) {
      setS({ status: "error", data: null, error: err?.message || "Couldn’t load insights." });
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const d = s.data;

  return (
    <AppShell active="insights" navigateTo={navigateTo} title="Listing insights">
      <PageHeader
        title="Listing insights"
        subtitle="How people respond to your listings. Views count each visitor once a day; your own visits aren’t counted."
        actions={<button type="button" className="hm-btn" onClick={() => navigateTo("add-property")}><Plus size={16} /> Add listing</button>}
      />
      {s.status === "loading" && <ListSkeleton rows={4} />}
      {s.status === "error" && <ErrorState message={s.error} onRetry={load} />}
      {s.status === "ready" && d.listings.length === 0 && (
        <EmptyState icon={BarChart3} title="No listings yet"
          message="Insights appear here once you list a property."
          action={<button type="button" className="hm-btn" onClick={() => navigateTo("add-property")}>List a property</button>} />
      )}
      {s.status === "ready" && d.listings.length > 0 && (
        <>
          <div className="in-tiles">
            <Tile icon={Eye} label={`Views, last ${d.window_days} days`} value={d.totals.views_30d} />
            <Tile icon={Bookmark} label="Saved by members" value={d.totals.saves} />
            <Tile icon={Inbox} label="Enquiries" value={d.totals.enquiries}
              note={d.totals.new_enquiries ? `${d.totals.new_enquiries} unread` : ""} onClick={() => navigateTo("enquiries")} />
            <Tile icon={CalendarDays} label="Visit requests waiting" value={d.totals.visits_requested}
              note={d.totals.visits_upcoming ? `${d.totals.visits_upcoming} confirmed upcoming` : ""} onClick={() => navigateTo("site-visits")} />
          </div>
          <Card title={`Daily views, last ${d.window_days} days`}>
            <ViewsChart daily={d.daily} />
          </Card>
          <h2 className="in-h2">Your listings</h2>
          <div className="in-list">
            {d.listings.map((l) => <ListingRow key={l.id} l={l} navigateTo={navigateTo} />)}
          </div>
        </>
      )}
    </AppShell>
  );
}

function Tile({ icon: Icon, label, value, note, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} className={`in-tile${onClick ? " is-link" : ""}`} onClick={onClick}>
      <span className="in-tile__icon"><Icon size={18} aria-hidden="true" /></span>
      <strong><CountUp value={value} /></strong>
      <span className="in-tile__label">{label}</span>
      {note && <span className="in-tile__note">{note}</span>}
    </Tag>
  );
}

/** One series, so no legend; hover tooltip per bar; table view for screen readers and exact values. */
function ViewsChart({ daily }) {
  const [hover, setHover] = useState(null);
  const max = useMemo(() => Math.max(1, ...daily.map((x) => x.views)), [daily]);
  const total = daily.reduce((a, x) => a + x.views, 0);
  const W = 720, H = 180, PAD_L = 34, PAD_B = 22, PAD_T = 10;
  const plotW = W - PAD_L - 8, plotH = H - PAD_B - PAD_T;
  const step = plotW / daily.length;
  const barW = Math.max(4, Math.min(16, step - 2));
  const top = niceMax(max);
  const y = (v) => PAD_T + plotH - (v / top) * plotH;
  const ticks = [0, top / 2, top];

  if (total === 0) {
    return <p className="mb-muted">No views yet in this period. Listings with photos, a map pin and a full description tend to get opened more.</p>;
  }
  return (
    <div className="in-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Bar chart of daily listing views; ${total} in total over ${daily.length} days`}
        onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={W - 8} y1={y(t)} y2={y(t)} className="in-chart__grid" />
            <text x={PAD_L - 6} y={y(t) + 4} textAnchor="end" className="in-chart__axis">{t}</text>
          </g>
        ))}
        {daily.map((x, i) => {
          const cx = PAD_L + i * step + step / 2;
          const h = Math.max(0, PAD_T + plotH - y(x.views));
          return (
            <g key={x.date} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={-1}>
              <rect x={cx - step / 2} y={PAD_T} width={step} height={plotH} fill="transparent" />
              {x.views > 0 && (
                <path className={`in-chart__bar${hover === i ? " is-on" : ""}`}
                  d={roundedTop(cx - barW / 2, PAD_T + plotH - h, barW, h, Math.min(4, h, barW / 2))} />
              )}
              {(i === daily.length - 1 || (i % 7 === 0 && i < daily.length - 4)) && (
                <text x={cx} y={H - 6} textAnchor="middle" className="in-chart__axis">{fmtDay(x.date)}</text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="in-chart__tip" style={{ left: `${((PAD_L + hover * step + step / 2) / W) * 100}%` }} role="status">
          <span>{fmtDay(daily[hover].date)}</span>
          <strong>{daily[hover].views} view{daily[hover].views === 1 ? "" : "s"}</strong>
        </div>
      )}
      <details className="in-chart__table">
        <summary>Show as table</summary>
        <table>
          <thead><tr><th scope="col">Date</th><th scope="col">Views</th></tr></thead>
          <tbody>{daily.filter((x) => x.views > 0).map((x) => <tr key={x.date}><td>{fmtDay(x.date)}</td><td>{x.views}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

const niceMax = (v) => {
  const steps = [2, 4, 6, 10, 20, 40, 60, 100, 200, 400, 600, 1000, 2000, 5000, 10000];
  return steps.find((s) => s >= v) || Math.ceil(v / 10000) * 10000;
};
// A bar anchored to the baseline with only its data end rounded.
const roundedTop = (x, yTop, w, h, r) =>
  `M${x},${yTop + h}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + w - r}Q${x + w},${yTop} ${x + w},${yTop + r}V${yTop + h}Z`;

function ListingRow({ l, navigateTo }) {
  const score = l.completeness.score;
  return (
    <Card className="in-row">
      <div className="in-row__main">
        <button type="button" className="mb-link" onClick={() => navigateTo(`property/${l.id}`)}>{l.title}</button>
        <span className="mb-muted">{[l.locality, l.city].filter(Boolean).join(", ")} · {inrWords(l.price)}{priceSuffix(l)}</span>
        <dl className="in-row__stats">
          <div><dt>Views (30 days)</dt><dd>{l.views_30d}</dd></div>
          <div><dt>All-time views</dt><dd>{l.views_total}</dd></div>
          <div><dt>Saves</dt><dd>{l.saves}</dd></div>
          <div><dt>Enquiries</dt><dd>{l.enquiries}{l.new_enquiries ? ` (${l.new_enquiries} new)` : ""}</dd></div>
          <div><dt>Visits</dt><dd>{l.visits_requested} waiting · {l.visits_upcoming} upcoming</dd></div>
        </dl>
      </div>
      <div className="in-row__quality">
        <div className="in-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score} aria-label="Listing completeness">
          <span style={{ width: `${score}%` }} />
        </div>
        <p className="in-row__score"><strong>{score}%</strong> complete</p>
        {l.completeness.tips.length > 0 ? (
          <ul>{l.completeness.tips.slice(0, 3).map((t) => <li key={t.key}>{t.label}</li>)}</ul>
        ) : <p className="mb-muted mb-small">Nothing missing. Nice work.</p>}
        <button type="button" className="hm-btn hm-btn--ghost" onClick={() => navigateTo("edit-property", l.id)}>Improve listing</button>
      </div>
    </Card>
  );
}
