import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardCheck, RefreshCw, CalendarDays, UserRound, Image as ImageIcon } from "lucide-react";

import "./Inspections.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader, StatCard } from "../../ui/Card";
import Badge from "../../ui/Badge";
import { ListSkeleton, EmptyState, ErrorState } from "../../ui/States";

import { getMyVisits, openVisitPhoto } from "../../../api/visitApi";
import { asList, formatDate } from "../../../utils/format";
import AppointmentTime from "../../ui/AppointmentTime";

const fmt = (v) => formatDate(v);

/**
 * Inspections — the owner's security visits under active Property
 * Protection orders (GET /api/security/visits/). Visits are scheduled and
 * completed by the HOMLYO security team; completed visits carry the
 * inspection report and private photos.
 */
function Inspections({ navigateTo }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [tab, setTab] = useState("upcoming"); // upcoming | completed | all
  const [photoError, setPhotoError] = useState("");

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      setItems(asList(await getMyVisits()));
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load inspections.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const scheduled = items.filter((i) => i.status === "scheduled").length;
    const completed = items.filter((i) => i.status === "completed").length;
    const cancelled = items.filter((i) => i.status === "cancelled").length;
    return { scheduled, completed, cancelled };
  }, [items]);

  const shown = useMemo(() => {
    if (tab === "upcoming") return items.filter((i) => i.status === "scheduled");
    if (tab === "completed") return items.filter((i) => i.status === "completed");
    return items;
  }, [items, tab]);

  const viewPhoto = async (photo) => {
    setPhotoError("");
    try {
      await openVisitPhoto(photo);
    } catch (err) {
      setPhotoError(err?.message || "Unable to open this photo.");
    }
  };

  return (
    <AppShell active="inspections" navigateTo={navigateTo} title="Inspections">
      <PageHeader
        title="Property inspections"
        subtitle="Security visits scheduled under your active protection plans."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      {status === "ready" && (
        <div className="ap-grid ap-grid--3" style={{ marginBottom: 20 }}>
          <StatCard icon={CalendarDays} tone="blue" value={counts.scheduled} label="Upcoming" />
          <StatCard icon={ClipboardCheck} tone="green" value={counts.completed} label="Completed" />
          <StatCard icon={ClipboardCheck} tone="amber" value={counts.cancelled} label="Cancelled" />
        </div>
      )}

      <Card>
        <div className="in-tabs">
          {["upcoming", "completed", "all"].map((t) => (
            <button key={t} className={tab === t ? "is-active" : ""} onClick={() => setTab(t)}>
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        {photoError && (
          <div className="hm-alert hm-alert--error" style={{ marginTop: 12 }}>{photoError}</div>
        )}

        <div style={{ marginTop: 16 }}>
          {status === "loading" ? (
            <ListSkeleton rows={4} />
          ) : status === "error" ? (
            <ErrorState message={error} onRetry={load} />
          ) : shown.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title={tab === "upcoming" ? "No upcoming inspections" : "Nothing here"}
              message="Once a protection plan is active, the HOMLYO security team schedules visits and you will be notified."
              action={
                <button className="hm-btn" onClick={() => navigateTo("security")}>
                  Property Protection
                </button>
              }
            />
          ) : (
            <div className="in-list">
              {shown.map((i) => (
                <div className="in-row" key={i.id}>
                  <div className="in-date">
                    <strong>{fmt(i.visit_date).split(" ")[0]}</strong>
                    <span>{fmt(i.visit_date).split(" ")[1]}</span>
                  </div>
                  <div className="in-body">
                    <strong>{i.property?.title || "Property inspection"}</strong>
                    <span>
                      <AppointmentTime visit={i} />
                      {i.plan_name ? ` · ${i.plan_name}` : ""}
                      {i.order_id ? ` · ${i.order_id}` : ""}
                    </span>
                    {i.executive_name && (
                      <span className="in-exec">
                        <UserRound size={13} /> {i.executive_name}
                        {i.executive_phone ? ` · ${i.executive_phone}` : ""}
                      </span>
                    )}
                    {i.notes && <span className="in-notes">{i.notes}</span>}
                    {i.report && (
                      <span className="in-notes">
                        <strong>Report:</strong> {i.report}
                      </span>
                    )}
                    {i.photos?.length > 0 && (
                      <span className="in-exec">
                        {i.photos.map((p, idx) => (
                          <button
                            key={p.id}
                            type="button"
                            className="au-link-btn"
                            onClick={() => viewPhoto(p)}
                          >
                            <ImageIcon size={13} /> {p.caption || `Photo ${idx + 1}`}
                          </button>
                        ))}
                      </span>
                    )}
                  </div>
                  <Badge status={i.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </AppShell>
  );
}

export default Inspections;
