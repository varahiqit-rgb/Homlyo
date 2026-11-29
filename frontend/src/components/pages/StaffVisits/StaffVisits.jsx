import { useCallback, useEffect, useState } from "react";
import { CalendarPlus, ClipboardCheck, RefreshCw, Upload } from "lucide-react";

import "../Inspections/Inspections.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import Badge from "../../ui/Badge";
import { ListSkeleton, EmptyState, ErrorState } from "../../ui/States";

import { useAuth } from "../../../auth/AuthContext";
import { canManageAssessments } from "../../../utils/auth";
import { errorMessageFrom } from "../../../utils/apiErrors";
import {
  getStaffActiveOrders,
  getStaffVisits,
  scheduleVisit,
  updateVisit,
  uploadVisitPhoto,
} from "../../../api/visitApi";
import { asList, formatDate, todayInIndia } from "../../../utils/format";
import AppointmentTime from "../../ui/AppointmentTime";

// Visits are booked in property-local time: "today" is today in India.
const todayIso = () => todayInIndia();

/**
 * Security team: schedule and run inspection visits for active Property
 * Protection orders. Visible only to admins / security executives; the API
 * (security/visits.py) enforces the same rule.
 */
function StaffVisits({ navigateTo }) {
  const { user } = useAuth();
  const allowed = canManageAssessments(user);

  const [orders, setOrders] = useState([]);
  const [visits, setVisits] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(null);

  const [planning, setPlanning] = useState(null); // order_id being scheduled
  const [form, setForm] = useState({ visit_date: todayIso(), start_time: "10:00", end_time: "11:00", notes: "" });
  const [reports, setReports] = useState({}); // visit id -> report text

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      const [o, v] = await Promise.all([getStaffActiveOrders(), getStaffVisits("scheduled")]);
      setOrders(asList(o));
      setVisits(asList(v));
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load the visit queue.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  const run = async (key, fn, okMessage) => {
    setBusy(key);
    setNotice("");
    setError("");
    try {
      await fn();
      setNotice(okMessage);
      await load();
      return true;
    } catch (err) {
      setError(errorMessageFrom(err, "The action failed."));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const submitSchedule = async (orderId) => {
    const ok = await run(`schedule-${orderId}`, () => scheduleVisit(orderId, form), "Visit scheduled; the owner has been notified.");
    if (ok) setPlanning(null);
  };

  if (!allowed) {
    return (
      <AppShell active="staff-visits" navigateTo={navigateTo} title="Protection visits">
        <ErrorState message="This page is only available to the HOMLYO security team." />
      </AppShell>
    );
  }

  return (
    <AppShell active="staff-visits" navigateTo={navigateTo} title="Protection visits">
      <PageHeader
        title="Protection visits"
        subtitle="Schedule inspections for active protection plans and record the results."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      {error && <div className="hm-alert hm-alert--error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="hm-alert hm-alert--success" style={{ marginBottom: 12 }}>{notice}</div>}

      {status === "loading" ? (
        <ListSkeleton rows={4} />
      ) : status === "error" ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="ap-grid ap-grid--2">
          <Card title="Scheduled visits">
            {visits.length === 0 ? (
              <EmptyState icon={ClipboardCheck} title="No scheduled visits" message="Schedule one from the active orders list." />
            ) : (
              <div className="in-list">
                {visits.map((v) => (
                  <div className="in-row" key={v.id} style={{ alignItems: "flex-start" }}>
                    <div className="in-body" style={{ flex: 1 }}>
                      <strong>{v.property?.title || `Order ${v.order_id}`}</strong>
                      <span>{formatDate(v.visit_date)} · <AppointmentTime visit={v} /> · {v.order_id}</span>
                      <span className="in-exec">{v.executive_name}</span>
                      <textarea
                        className="hm-input"
                        rows={2}
                        placeholder="Inspection report (required to complete)"
                        value={reports[v.id] || ""}
                        onChange={(e) => setReports((r) => ({ ...r, [v.id]: e.target.value }))}
                        style={{ marginTop: 8 }}
                      />
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                        <button
                          className="hm-btn"
                          disabled={busy !== null}
                          onClick={() => run(`complete-${v.id}`,
                            () => updateVisit(v.id, { action: "complete", report: reports[v.id] || "" }),
                            "Visit completed; the owner can now read the report.")}
                        >
                          Complete
                        </button>
                        <button
                          className="hm-btn hm-btn--ghost"
                          disabled={busy !== null}
                          onClick={() => run(`cancel-${v.id}`, () => updateVisit(v.id, { action: "cancel" }), "Visit cancelled.")}
                        >
                          Cancel visit
                        </button>
                        <label className="hm-btn hm-btn--ghost" style={{ cursor: "pointer" }}>
                          <Upload size={14} /> Add photo
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            hidden
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (file) run(`photo-${v.id}`, () => uploadVisitPhoto(v.id, file), "Photo uploaded.");
                            }}
                          />
                        </label>
                        {v.photos?.length ? <span className="in-exec">{v.photos.length} photo(s)</span> : null}
                      </div>
                    </div>
                    <Badge status={v.status} />
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="Active protection orders">
            {orders.length === 0 ? (
              <EmptyState icon={CalendarPlus} title="No active orders" message="Paid, active protection orders appear here." />
            ) : (
              <div className="in-list">
                {orders.map((o) => (
                  <div className="in-row" key={o.order_id} style={{ alignItems: "flex-start" }}>
                    <div className="in-body" style={{ flex: 1 }}>
                      <strong>{o.property?.title || `Property for ${o.order_id}`}</strong>
                      <span>
                        {o.plan_name} · {o.owner_name} · until {o.end_date}
                        {o.property?.location ? ` · ${o.property.location}, ${o.property.city}` : ""}
                      </span>
                      {planning === o.order_id ? (
                        <div className="ap-form" style={{ marginTop: 8 }}>
                          <input className="hm-input" type="date" min={todayIso()} max={o.end_date || undefined}
                            value={form.visit_date} onChange={(e) => setForm((f) => ({ ...f, visit_date: e.target.value }))} />
                          <span className="pr-meta">Times are India Standard Time (IST) at the property.</span>
                          <div style={{ display: "flex", gap: 8 }}>
                            <input className="hm-input" type="time" aria-label="Start time (IST)" value={form.start_time}
                              onChange={(e) => setForm((f) => ({ ...f, start_time: e.target.value }))} />
                            <input className="hm-input" type="time" aria-label="End time (IST)" value={form.end_time}
                              onChange={(e) => setForm((f) => ({ ...f, end_time: e.target.value }))} />
                          </div>
                          <input className="hm-input" placeholder="Notes for the owner (optional)" value={form.notes}
                            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
                          <div style={{ display: "flex", gap: 8 }}>
                            <button className="hm-btn" disabled={busy !== null} onClick={() => submitSchedule(o.order_id)}>
                              Schedule
                            </button>
                            <button className="hm-btn hm-btn--ghost" onClick={() => setPlanning(null)}>Close</button>
                          </div>
                        </div>
                      ) : (
                        <button className="au-link-btn" style={{ marginTop: 6 }} onClick={() => setPlanning(o.order_id)}>
                          <CalendarPlus size={13} /> Schedule visit
                        </button>
                      )}
                    </div>
                    {o.has_scheduled_visit ? <Badge status="scheduled" /> : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </AppShell>
  );
}

export default StaffVisits;
