import { useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";

import Card, { CardLink } from "../../ui/Card";
import Badge from "../../ui/Badge";
import { EmptyState, ErrorState, ListSkeleton } from "../../ui/States";

import {
  getAdminAssessments,
  getSecurityPlans,
  decideAssessment,
} from "../../../api/securityApi";
import { formatDate } from "../../../utils/format";
import { displayLabel } from "../../../utils/displayLabel";

const todayISO = () => new Date().toISOString().slice(0, 10);

/**
 * Staff-only Property Protection inspection queue: the wired API path for
 * moving an assessment through
 *   requested -> scheduled -> in_progress -> completed (or cancelled)
 * Only rendered for admin/staff users (see Dashboard.jsx) - the backend
 * also enforces IsAdminRole on every call here.
 */
export default function AdminAssessmentQueue() {
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [error, setError] = useState("");
  const [assessments, setAssessments] = useState([]);
  const [plans, setPlans] = useState([]);
  const [rowState, setRowState] = useState({}); // id -> { date, eligibility, plan, busy, msg }

  const load = async () => {
    setStatus("loading");
    setError("");
    try {
      const [list, planList] = await Promise.all([
        getAdminAssessments(),
        getSecurityPlans().catch(() => []),
      ]);
      setAssessments(Array.isArray(list) ? list : list?.results || []);
      setPlans(Array.isArray(planList) ? planList : []);
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load the assessment queue.");
      setStatus("error");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const patchRow = (id, patch) =>
    setRowState((s) => ({ ...s, [id]: { ...s[id], ...patch } }));

  const act = async (assessment, payload) => {
    patchRow(assessment.id, { busy: true, msg: "" });
    try {
      const updated = await decideAssessment(assessment.id, payload);
      setAssessments((list) => list.map((a) => (a.id === updated.id ? updated : a)));
      patchRow(assessment.id, { busy: false, msg: "" });
    } catch (err) {
      patchRow(assessment.id, { busy: false, msg: err?.message || "Action failed." });
    }
  };

  const open = assessments.filter((a) => !["completed", "cancelled"].includes(a.status));

  return (
    <Card
      title="Admin · Protection assessment queue"
      action={<CardLink onClick={load}>Refresh</CardLink>}
    >
      {status === "loading" && <ListSkeleton rows={3} />}
      {status === "error" && <ErrorState message={error} onRetry={load} />}
      {status === "ready" && open.length === 0 && (
        <EmptyState
          icon={ClipboardCheck}
          title="No open assessments"
          message="New Property Protection assessment requests will appear here."
        />
      )}
      {status === "ready" && open.length > 0 && (
        <div className="ap-list">
          {open.map((a) => {
            const row = rowState[a.id] || {};
            return (
              <div key={a.id} className="ap-listrow" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                <div className="ap-listrow__body" style={{ minWidth: 220 }}>
                  <strong>{a.property?.title || `Property #${a.property_id}`}</strong>
                  <span>
                    {a.property?.city || "—"} · requested{" "}
                    {formatDate(a.created_at)}
                  </span>
                  <div style={{ marginTop: 6 }}>
                    <Badge status={a.status}>{displayLabel(a.status_display)}</Badge>
                    {a.priority && <Badge status="verified">Priority</Badge>}
                  </div>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  {(a.status === "requested" || a.status === "scheduled") && (
                    <>
                      <input
                        type="date"
                        className="hm-input"
                        style={{ width: 150 }}
                        min={todayISO()}
                        value={row.date || a.scheduled_date || ""}
                        onChange={(e) => patchRow(a.id, { date: e.target.value })}
                      />
                      <button
                        className="hm-btn hm-btn--ghost"
                        disabled={row.busy || !(row.date || a.scheduled_date)}
                        onClick={() =>
                          act(a, { decision: "schedule", scheduled_date: row.date || a.scheduled_date })
                        }
                      >
                        Schedule
                      </button>
                      <button
                        className="hm-btn hm-btn--ghost"
                        disabled={row.busy}
                        onClick={() => act(a, { decision: "start" })}
                      >
                        Start inspection
                      </button>
                    </>
                  )}

                  {(a.status === "scheduled" || a.status === "in_progress") && (
                    <>
                      <select
                        className="hm-input"
                        style={{ width: 140 }}
                        value={row.eligibility || ""}
                        onChange={(e) => patchRow(a.id, { eligibility: e.target.value })}
                      >
                        <option value="">Eligibility…</option>
                        <option value="eligible">Eligible</option>
                        <option value="not_eligible">Not eligible</option>
                      </select>
                      <select
                        className="hm-input"
                        style={{ width: 160 }}
                        value={row.plan || ""}
                        onChange={(e) => patchRow(a.id, { plan: e.target.value })}
                      >
                        <option value="">Recommend plan…</option>
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                      <button
                        className="hm-btn"
                        disabled={row.busy || !row.eligibility}
                        onClick={() =>
                          act(a, {
                            decision: "complete",
                            eligibility: row.eligibility,
                            ...(row.plan ? { recommended_plan: row.plan } : {}),
                          })
                        }
                      >
                        Complete
                      </button>
                    </>
                  )}

                  <button
                    className="hm-btn hm-btn--ghost"
                    style={{ color: "var(--hm-danger)" }}
                    disabled={row.busy}
                    onClick={() => act(a, { decision: "cancel" })}
                  >
                    Cancel
                  </button>
                </div>

                {row.msg && (
                  <p style={{ width: "100%", margin: "6px 0 0", color: "var(--hm-danger)", fontSize: "var(--hm-fs-sm)" }}>
                    {row.msg}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
