import { useCallback, useEffect, useState } from "react";
import { BellRing, Briefcase, CalendarDays, Check, FileUp, PhoneCall, Search, Trash2, X } from "lucide-react";

import { fetchAuthedBlobUrl } from "../../api/api";
import {
  cancelCallback, createProfessional, deleteProfessionalDocument, deleteSavedSearch, getCallbacks,
  getMyProfessional, getSavedSearches, getSiteVisits, markSavedSearchSeen, professionalDocumentUrl,
  siteVisitAction, updateProfessional, updateSavedSearch, uploadProfessionalDocument,
} from "../../api/platformApi";
import AppShell from "../../components/ui/AppShell";
import Card, { PageHeader } from "../../components/ui/Card";
import { EmptyState, ErrorState, ListSkeleton } from "../../components/ui/States";
import { tabLabel } from "../../constants/finder";
import { asList, formatDate } from "../../utils/format";
import "./member.css";
import { displayLabel } from "../../utils/displayLabel";

const errText = (err, fb) => {
  const d = err?.data?.errors || err?.data || {};
  const first = d && typeof d === "object" ? Object.values(d).flat()[0] : "";
  return (typeof first === "string" && first) || err?.message || fb;
};

function useLoad(loader) {
  const [s, setS] = useState({ status: "loading", data: null, error: "" });
  const load = useCallback(async () => {
    setS((x) => ({ ...x, status: "loading", error: "" }));
    try {
      setS({ status: "ready", data: await loader(), error: "" });
    } catch (err) {
      setS({ status: "error", data: null, error: err?.message || "Couldn’t load this page." });
    }
  }, [loader]);
  useEffect(() => {
    load();
  }, [load]);
  return [s, load, (data) => setS((x) => ({ ...x, data }))];
}

// ---------------------------------------------------------------- Saved searches
const describe = (params = {}) => {
  const bits = [];
  if (params.category) bits.push(tabLabel(params.category));
  if (params.q) bits.push(`“${params.q}”`);
  if (params.city) bits.push(params.city);
  if (params.property_type) bits.push(params.property_type.replace(/_/g, " "));
  if (params.min_price || params.max_price) bits.push(`₹${params.min_price || 0} – ${params.max_price || "any"}`);
  if (params.min_bedrooms) bits.push(`${params.min_bedrooms}+ bedrooms`);
  const rest = Object.keys(params).length - bits.length;
  if (rest > 0) bits.push(`+${rest} more filter${rest === 1 ? "" : "s"}`);
  return bits.join(" · ") || "All properties";
};

export function SavedSearchesPage({ navigateTo }) {
  const [s, reload, setData] = useLoad(useCallback(() => getSavedSearches(), []));
  const [err, setErr] = useState("");
  const list = asList(s.data);

  const open = async (row) => {
    try {
      await markSavedSearchSeen(row.id);
    } catch {
      /* opening the results matters more than the marker */
    }
    navigateTo(`search?${new URLSearchParams(row.params).toString()}`);
  };
  const toggleAlerts = async (row) => {
    setErr("");
    try {
      const upd = await updateSavedSearch(row.id, { alerts_enabled: !row.alerts_enabled });
      setData(list.map((r) => (r.id === row.id ? upd : r)));
    } catch (e) {
      setErr(errText(e, "Couldn’t update alerts."));
    }
  };
  const setEmail = async (row, email_frequency) => {
    setErr("");
    try {
      const upd = await updateSavedSearch(row.id, { email_frequency });
      setData(list.map((r) => (r.id === row.id ? upd : r)));
    } catch (e) {
      setErr(errText(e, "Couldn’t update e-mail alerts."));
    }
  };
  const remove = async (row) => {
    setErr("");
    try {
      await deleteSavedSearch(row.id);
      setData(list.filter((r) => r.id !== row.id));
    } catch (e) {
      setErr(errText(e, "Couldn’t delete this search."));
    }
  };

  return (
    <AppShell active="saved-searches" navigateTo={navigateTo} title="Saved searches">
      <PageHeader
        title="Saved searches & alerts"
        subtitle="Searches you saved. New matches are checked about once an hour and appear in Notifications; you can also get a daily or weekly e-mail digest."
        actions={<button type="button" className="hm-btn" onClick={() => navigateTo("search")}><Search size={16} /> New search</button>}
      />
      {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}
      {s.status === "loading" && <ListSkeleton rows={3} />}
      {s.status === "error" && <ErrorState message={s.error} onRetry={reload} />}
      {s.status === "ready" && list.length === 0 && (
        <EmptyState icon={BellRing} title="No saved searches yet"
          message="Run a search, then choose “Save search” to get alerts about new matches."
          action={<button type="button" className="hm-btn" onClick={() => navigateTo("search")}>Search properties</button>} />
      )}
      <div className="mb-list">
        {list.map((row) => (
          <Card key={row.id} className="mb-row">
            <div className="mb-row__main">
              <strong>{row.name}</strong>
              <span className="mb-muted">{describe(row.params)}</span>
              {row.last_alert_count > 0 && (
                <span className="ap-badge ap-badge--info">{row.last_alert_count} new since you last looked</span>
              )}
            </div>
            <div className="mb-row__actions">
              <label className="mb-switch">
                <input type="checkbox" checked={row.alerts_enabled} onChange={() => toggleAlerts(row)} />
                Alerts {row.alerts_enabled ? "on" : "off"}
              </label>
              <label className="mb-email">
                <span className="sr-only">E-mail for {row.name}</span>
                <select className="hm-input" value={row.email_frequency || "off"} disabled={!row.alerts_enabled}
                  onChange={(e) => setEmail(row, e.target.value)}>
                  <option value="off">No e-mail</option>
                  <option value="daily">Daily e-mail</option>
                  <option value="weekly">Weekly e-mail</option>
                </select>
              </label>
              <button type="button" className="hm-btn hm-btn--ghost" onClick={() => open(row)}>View results</button>
              <button type="button" className="hm-btn hm-btn--ghost" aria-label={`Delete ${row.name}`} onClick={() => remove(row)}>
                <Trash2 size={16} />
              </button>
            </div>
          </Card>
        ))}
      </div>
    </AppShell>
  );
}

// ---------------------------------------------------------------- Site visits
const VISIT_TONE = { requested: "warning", confirmed: "success", declined: "danger", cancelled: "neutral", completed: "info" };

export function SiteVisitsPage({ navigateTo }) {
  const [role, setRole] = useState("visitor");
  const loader = useCallback(() => getSiteVisits({ role, page_size: 50 }), [role]);
  const [s, reload, setData] = useLoad(loader);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState("");
  const [confirming, setConfirming] = useState(null);
  const list = asList(s.data);

  const act = async (v, action, body) => {
    setBusy(v.id);
    setErr("");
    try {
      const upd = await siteVisitAction(v.id, action, body);
      setData({ ...(s.data || {}), results: list.map((r) => (r.id === v.id ? upd : r)) });
      setConfirming(null);
    } catch (e) {
      setErr(errText(e, "Couldn’t update this visit."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <AppShell active="site-visits" navigateTo={navigateTo} title="Site visits">
      <PageHeader title="Site visits" subtitle="Visits you’ve requested, and requests from people who want to see your properties." />
      <div className="mb-tabs" role="tablist" aria-label="Visit type">
        {[["visitor", "I requested"], ["owner", "For my properties"]].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={role === k} className={`mb-tab${role === k ? " is-on" : ""}`} onClick={() => setRole(k)}>{l}</button>
        ))}
      </div>
      {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}
      {s.status === "loading" && <ListSkeleton rows={3} />}
      {s.status === "error" && <ErrorState message={s.error} onRetry={reload} />}
      {s.status === "ready" && list.length === 0 && (
        <EmptyState icon={CalendarDays} title={role === "owner" ? "No visit requests yet" : "You haven’t requested any visits"}
          message={role === "owner" ? "When someone asks to see one of your properties it appears here." : "Open a property and choose “Request a site visit”."}
          action={role === "visitor" ? <button type="button" className="hm-btn" onClick={() => navigateTo("search")}>Find properties</button> : null} />
      )}
      <div className="mb-list">
        {list.map((v) => (
          <Card key={v.id} className="mb-row">
            <div className="mb-row__main">
              <button type="button" className="mb-link" onClick={() => v.property && navigateTo(`property/${v.property}`)}>
                {v.property_title}
              </button>
              <span className="mb-muted">
                {formatDate(v.preferred_date)} · {v.preferred_slot_display}
                {v.confirmed_time ? ` · confirmed for ${v.confirmed_time.slice(0, 5)}` : ""}
                {v.property_city ? ` · ${v.property_city}` : ""}
              </span>
              <span className="mb-muted">{role === "owner" ? `From ${v.other_party?.name}` : `With ${v.other_party?.name}`}</span>
              {v.note && <span className="mb-quote">“{v.note}”</span>}
              {v.owner_note && <span className="mb-quote">Owner: “{v.owner_note}”</span>}
            </div>
            <div className="mb-row__actions">
              <span className={`ap-badge ap-badge--${VISIT_TONE[v.status] || "neutral"}`}>{displayLabel(v.status_display)}</span>
              {v.role === "owner" && v.status === "requested" && (
                <>
                  <button type="button" className="hm-btn" disabled={busy === v.id} onClick={() => setConfirming(v)}><Check size={16} /> Confirm</button>
                  <button type="button" className="hm-btn hm-btn--ghost" disabled={busy === v.id} onClick={() => act(v, "decline")}><X size={16} /> Decline</button>
                </>
              )}
              {v.role === "owner" && v.status === "confirmed" && (
                <>
                  <button type="button" className="hm-btn hm-btn--ghost" disabled={busy === v.id} onClick={() => act(v, "complete")}>Mark completed</button>
                  <button type="button" className="hm-btn hm-btn--ghost" disabled={busy === v.id} onClick={() => act(v, "decline")}>Cancel visit</button>
                </>
              )}
              {v.role === "visitor" && ["requested", "confirmed"].includes(v.status) && (
                <button type="button" className="hm-btn hm-btn--ghost" disabled={busy === v.id} onClick={() => act(v, "cancel")}>Cancel request</button>
              )}
            </div>
          </Card>
        ))}
      </div>
      {confirming && <ConfirmVisit visit={confirming} busy={busy === confirming.id} onCancel={() => setConfirming(null)}
        onConfirm={(body) => act(confirming, "confirm", body)} />}
    </AppShell>
  );
}

function ConfirmVisit({ visit, busy, onCancel, onConfirm }) {
  const [time, setTime] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="mb-scrim" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="mb-dialog" role="dialog" aria-modal="true" aria-labelledby="cv-title">
        <h2 id="cv-title">Confirm the visit</h2>
        <p className="mb-muted">{visit.property_title} · {formatDate(visit.preferred_date)} · {visit.preferred_slot_display}</p>
        <label className="hm-label" htmlFor="cv-time">Exact time (optional)</label>
        <input id="cv-time" type="time" className="hm-input" value={time} onChange={(e) => setTime(e.target.value)} />
        <label className="hm-label" htmlFor="cv-note">Note for the visitor (optional)</label>
        <textarea id="cv-note" className="hm-input" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Ask for the security desk at Gate 2" />
        <p className="mb-muted mb-small">Don’t include your phone number: the visitor is notified through HOMLYO.</p>
        <div className="mb-dialog__actions">
          <button type="button" className="hm-btn hm-btn--ghost" onClick={onCancel}>Back</button>
          <button type="button" className="hm-btn" disabled={busy}
            onClick={() => onConfirm({ ...(time ? { confirmed_time: time } : {}), owner_note: note })}>
            {busy ? "Saving…" : "Confirm visit"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Callbacks
export function CallbacksPage({ navigateTo }) {
  const [s, reload, setData] = useLoad(useCallback(() => getCallbacks({ page_size: 50 }), []));
  const [err, setErr] = useState("");
  const list = asList(s.data);
  const cancel = async (c) => {
    setErr("");
    try {
      const upd = await cancelCallback(c.id);
      setData({ ...(s.data || {}), results: list.map((r) => (r.id === c.id ? upd : r)) });
    } catch (e) {
      setErr(errText(e, "Couldn’t cancel this request."));
    }
  };
  return (
    <AppShell active="callbacks" navigateTo={navigateTo} title="Callback requests">
      <PageHeader title="Callback requests" subtitle="Calls you’ve asked the HOMLYO team to make."
        actions={<button type="button" className="hm-btn" onClick={() => navigateTo("support")}><PhoneCall size={16} /> New request</button>} />
      {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}
      {s.status === "loading" && <ListSkeleton rows={3} />}
      {s.status === "error" && <ErrorState message={s.error} onRetry={reload} />}
      {s.status === "ready" && list.length === 0 && (
        <EmptyState icon={PhoneCall} title="No callback requests" message="Ask for a call at a time that suits you."
          action={<button type="button" className="hm-btn" onClick={() => navigateTo("support")}>Request a callback</button>} />
      )}
      <div className="mb-list">
        {list.map((c) => (
          <Card key={c.id} className="mb-row">
            <div className="mb-row__main">
              <strong>{displayLabel(c.topic_display)}</strong>
              <span className="mb-muted">{formatDate(c.preferred_date)} · {c.slot_display} · {c.phone}</span>
              {c.property_title && <span className="mb-muted">About: {c.property_title}</span>}
              {c.note && <span className="mb-quote">“{c.note}”</span>}
              {c.staff_note && <span className="mb-quote">HOMLYO: “{c.staff_note}”</span>}
            </div>
            <div className="mb-row__actions">
              <span className="ap-badge ap-badge--neutral">{displayLabel(c.status_display)}</span>
              {["requested", "scheduled"].includes(c.status) && (
                <button type="button" className="hm-btn hm-btn--ghost" onClick={() => cancel(c)}>Cancel</button>
              )}
            </div>
          </Card>
        ))}
      </div>
    </AppShell>
  );
}

// ---------------------------------------------------------------- Agent / builder profile
const DOC_TYPES = [
  ["rera_certificate", "RERA registration certificate"],
  ["company_registration", "Company / firm registration"],
  ["gst_certificate", "GST certificate"],
  ["identity", "Identity proof of the applicant"],
  ["other", "Other supporting document"],
];
const STATUS_TONE = { pending: "warning", verified: "success", changes_requested: "danger", rejected: "danger" };
const EMPTY = { kind: "agent", display_name: "", company_name: "", rera_number: "", city: "", state: "", years_experience: "", about: "", website: "" };

export function ProfessionalPage({ navigateTo }) {
  const [s, reload, setData] = useLoad(useCallback(() => getMyProfessional(), []));
  const profile = s.data?.profile || null;
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const [docType, setDocType] = useState("rera_certificate");

  useEffect(() => {
    if (profile) {
      setForm({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, profile[k] ?? ""])) });
    }
  }, [profile]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ ok: "", err: "" });
    const body = { ...form, years_experience: form.years_experience === "" ? null : Number(form.years_experience) };
    try {
      const p = profile ? await updateProfessional(body) : await createProfessional(body);
      setData({ profile: p });
      setEditing(false);
      setMsg({ ok: profile ? "Profile updated." : "Application submitted. Now upload your documents.", err: "" });
    } catch (err) {
      setMsg({ ok: "", err: errText(err, "Couldn’t save your profile.") });
    } finally {
      setBusy(false);
    }
  };
  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setMsg({ ok: "", err: "" });
    try {
      await uploadProfessionalDocument(docType, file);
      await reload();
      setMsg({ ok: "Document uploaded.", err: "" });
    } catch (err) {
      setMsg({ ok: "", err: errText(err, "Upload failed. Use a PDF, JPG, PNG or WebP under the size limit.") });
    } finally {
      setBusy(false);
    }
  };
  const removeDoc = async (d) => {
    setMsg({ ok: "", err: "" });
    try {
      await deleteProfessionalDocument(d.id);
      await reload();
    } catch (err) {
      setMsg({ ok: "", err: errText(err, "Couldn’t remove the document.") });
    }
  };
  const viewDoc = async (d) => {
    try {
      const url = await fetchAuthedBlobUrl(professionalDocumentUrl(d.id));
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setMsg({ ok: "", err: errText(err, "Couldn’t open the document.") });
    }
  };

  const showForm = !profile || editing;

  return (
    <AppShell active="professional" navigateTo={navigateTo} title="Agent / builder profile">
      <PageHeader title="Agent / builder profile"
        subtitle="Apply for a verified professional profile. After HOMLYO reviews your documents, your listings show “Verified agent” or “Verified builder”." />
      {msg.err && <div className="hm-alert hm-alert--error" role="alert">{msg.err}</div>}
      {msg.ok && <div className="hm-alert hm-alert--success" role="status">{msg.ok}</div>}
      {s.status === "loading" && <ListSkeleton rows={4} />}
      {s.status === "error" && <ErrorState message={s.error} onRetry={reload} />}

      {s.status === "ready" && profile && (
        <Card className="mb-status">
          <div>
            <span className={`ap-badge ap-badge--${STATUS_TONE[profile.status] || "neutral"}`}>{displayLabel(profile.status_display)}</span>
            <h2 className="mb-h2">{profile.display_name} <small>· {displayLabel(profile.kind_display)}</small></h2>
            <p className="mb-muted">
              {profile.status === "pending" && "HOMLYO admins are reviewing your application. You’ll get a notification with the outcome."}
              {profile.status === "verified" && `Verified${profile.reviewed_at ? ` on ${formatDate(profile.reviewed_at)}` : ""}. Changing your name, company, type or RERA number sends the profile back for review.`}
              {profile.status === "changes_requested" && "HOMLYO needs more information. Update your profile or upload a document and it goes back for review."}
              {profile.status === "rejected" && "This application was not approved."}
            </p>
            {profile.review_note && <p className="mb-quote">Reviewer: “{profile.review_note}”</p>}
          </div>
          <div className="mb-row__actions">
            {profile.status === "verified" && (
              <button type="button" className="hm-btn hm-btn--ghost" onClick={() => navigateTo(`professional/${profile.id}`)}>View public profile</button>
            )}
            {!editing && profile.status !== "rejected" && (
              <button type="button" className="hm-btn hm-btn--ghost" onClick={() => setEditing(true)}>Edit details</button>
            )}
          </div>
        </Card>
      )}

      {s.status === "ready" && showForm && (
        <Card title={profile ? "Edit details" : "Apply"}>
          <form className="mb-form" onSubmit={save}>
            <fieldset className="mb-kind">
              <legend className="hm-label">I am a</legend>
              {[["agent", "Real-estate agent"], ["builder", "Builder / developer"]].map(([k, l]) => (
                <label key={k} className={`mb-kind__opt${form.kind === k ? " is-on" : ""}`}>
                  <input type="radio" name="kind" value={k} checked={form.kind === k} onChange={set("kind")} /> {l}
                </label>
              ))}
            </fieldset>
            <div className="mb-grid">
              <Field id="pr-name" label="Name buyers will see" value={form.display_name} onChange={set("display_name")} required />
              <Field id="pr-company" label={`Company / firm${form.kind === "builder" ? "" : " (optional)"}`} value={form.company_name} onChange={set("company_name")} required={form.kind === "builder"} />
              <Field id="pr-rera" label="RERA registration number" value={form.rera_number} onChange={set("rera_number")} help="As issued by your state RERA authority, if applicable." />
              <Field id="pr-city" label="City" value={form.city} onChange={set("city")} required />
              <Field id="pr-state" label="State" value={form.state} onChange={set("state")} />
              <Field id="pr-years" label="Years of experience" type="number" value={form.years_experience} onChange={set("years_experience")} />
              <Field id="pr-web" label="Website (optional)" type="url" value={form.website} onChange={set("website")} />
            </div>
            <label className="hm-label" htmlFor="pr-about">About (optional)</label>
            <textarea id="pr-about" className="hm-input" rows={4} maxLength={1500} value={form.about} onChange={set("about")} />
            <div className="mb-dialog__actions">
              {profile && <button type="button" className="hm-btn hm-btn--ghost" onClick={() => setEditing(false)}>Cancel</button>}
              <button type="submit" className="hm-btn" disabled={busy}><Briefcase size={16} /> {busy ? "Saving…" : profile ? "Save changes" : "Submit application"}</button>
            </div>
          </form>
        </Card>
      )}

      {s.status === "ready" && profile && profile.status !== "rejected" && (
        <Card title="Documents">
          <p className="mb-muted">Private: only you and HOMLYO admins can open these. Upload your RERA certificate and company registration; PDF, JPG, PNG or WebP.</p>
          <ul className="mb-docs">
            {(profile.documents || []).map((d) => (
              <li key={d.id}>
                <span>{displayLabel(d.doc_type_display)}{d.original_name ? ` · ${d.original_name}` : ""}</span>
                <span className="mb-row__actions">
                  <button type="button" className="hm-btn hm-btn--ghost" onClick={() => viewDoc(d)}>View</button>
                  {profile.status !== "verified" && (
                    <button type="button" className="hm-btn hm-btn--ghost" aria-label="Remove document" onClick={() => removeDoc(d)}><Trash2 size={15} /></button>
                  )}
                </span>
              </li>
            ))}
            {(profile.documents || []).length === 0 && <li className="mb-muted">No documents yet. The review can’t start without them.</li>}
          </ul>
          <div className="mb-upload">
            <label className="hm-label" htmlFor="pr-doctype">Document type</label>
            <select id="pr-doctype" className="hm-input" value={docType} onChange={(e) => setDocType(e.target.value)}>
              {DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <label className="hm-btn" aria-disabled={busy}>
              <FileUp size={16} /> Choose file
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" hidden onChange={upload} disabled={busy} />
            </label>
          </div>
        </Card>
      )}
    </AppShell>
  );
}

function Field({ id, label, help, ...rest }) {
  return (
    <div className="mb-field">
      <label className="hm-label" htmlFor={id}>{label}</label>
      <input id={id} className="hm-input" {...rest} />
      {help && <span className="mb-muted mb-small">{help}</span>}
    </div>
  );
}
