import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Building2, ClipboardCheck, Eye, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";

import "../Properties/Properties.css";
import "../../listings/listings.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import Badge from "../../ui/Badge";
import ConfirmDialog from "../../ui/ConfirmDialog";
import PropertyImage from "../../ui/PropertyImage";
import Price from "../../ui/Price";
import Pagination from "../../listings/Pagination";
import { EmptyState, ErrorState, ListSkeleton } from "../../ui/States";

import { deleteProperty, getProperties, patchProperty } from "../../../api/propertyApi";
import { getDashboardSummary, getPropertyServices } from "../../../api/dashboardApi";
import { startAssessment } from "../../../api/securityApi";
import { PURPOSE_LABELS } from "../../../constants/categories";
import { PURPOSE_OPTIONS, SORT_OPTIONS, propertyTypeLabel } from "../../../constants/finder";
import { asList, formatDate } from "../../../utils/format";
import { errorMessageFrom } from "../../../utils/apiErrors";
import { displayLabel } from "../../../utils/displayLabel";

const PAGE_SIZE = 10;

const STATUS_OPTIONS = [
  { key: "available", label: "Available" },
  { key: "sold", label: "Sold" },
  { key: "rented", label: "Rented / leased" },
];
const STATUS_LABEL = Object.fromEntries(STATUS_OPTIONS.map((o) => [o.key, o.label]));

const VERIFICATION_LABEL = {
  not_requested: "Verification not requested",
  approved: "Legally verified",
  pending: "Verification requested",
  in_review: "Verification in review",
  rejected: "Verification declined",
};

/**
 * MY PROPERTIES - the signed-in user's own listings (GET ?mine=1, scoped
 * server-side). Owners can open, edit, mark sold/rented/available and
 * delete their listings; the API enforces owner-or-admin on every change.
 * A status-only change keeps an existing "Legally verified" badge.
 */
function MyProperties({ navigateTo }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [purpose, setPurpose] = useState("");
  const [ordering, setOrdering] = useState("");
  const [page, setPage] = useState(1);

  const [state, setState] = useState({ status: "loading", items: [], count: 0, error: "" });
  const [stats, setStats] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null); // { kind, text }
  const [toDelete, setToDelete] = useState(null);
  // Per-listing service statuses (GET /api/dashboard/property-services/).
  const [services, setServices] = useState({});
  const [toAssess, setToAssess] = useState(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setState((s) => ({ ...s, status: "loading", error: "" }));
    const params = new URLSearchParams({ mine: "1", page_size: String(PAGE_SIZE) });
    if (q.trim()) params.set("q", q.trim());
    if (status) params.set("status", status);
    if (purpose) params.set("purpose", purpose);
    if (ordering) params.set("ordering", ordering);
    if (page > 1) params.set("page", String(page));
    try {
      const data = await getProperties(params.toString());
      if (mine !== seq.current) return;
      const rows = asList(data);
      setState({ status: "ready", items: rows, count: data?.count ?? rows.length, error: "" });
    } catch (err) {
      if (mine !== seq.current) return;
      if (err?.status === 404 && page > 1) {
        setPage(1);
        return;
      }
      setState({ status: "error", items: [], count: 0, error: err?.message || "Unable to load your properties." });
    }
  }, [q, status, purpose, ordering, page]);

  const loadStats = useCallback(() => {
    getDashboardSummary().then(setStats).catch(() => setStats(null));
    getPropertyServices()
      .then((d) => setServices(Object.fromEntries((d?.properties || []).map((r) => [r.id, r]))))
      .catch(() => setServices({}));
  }, []);

  const confirmAssessment = async () => {
    const p = toAssess;
    setBusy(p.id);
    try {
      await startAssessment(p.id);
      setNotice({ kind: "success", text: `Security assessment requested for "${p.title}".` });
      loadStats();
    } catch (err) {
      setNotice({ kind: "error", text: errorMessageFrom(err, "The assessment couldn't be requested.") });
    } finally {
      setBusy(null);
      setToAssess(null);
    }
  };

  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const changeStatus = async (p, value) => {
    setBusy(p.id);
    setNotice(null);
    try {
      const updated = await patchProperty(p.id, { status: value });
      setState((s) => ({
        ...s,
        items: s.items.map((x) => (x.id === p.id ? { ...x, status: updated?.status || value } : x)),
      }));
      setNotice({ kind: "success", text: `"${p.title}" is now marked ${STATUS_LABEL[value].toLowerCase()}.` });
      loadStats();
    } catch (err) {
      setNotice({ kind: "error", text: errorMessageFrom(err, "Couldn't update the listing status.") });
    } finally {
      setBusy(null);
    }
  };

  const confirmDelete = async () => {
    const p = toDelete;
    setBusy(p.id);
    try {
      await deleteProperty(p.id);
      setToDelete(null);
      setNotice({ kind: "success", text: `"${p.title}" was deleted.` });
      loadStats();
      if (state.items.length === 1 && page > 1) setPage(page - 1);
      else load();
    } catch (err) {
      setToDelete(null);
      setNotice({ kind: "error", text: errorMessageFrom(err, "Couldn't delete the listing.") });
    } finally {
      setBusy(null);
    }
  };

  const filtered = Boolean(q || status || purpose);
  const pageCount = Math.max(1, Math.ceil(state.count / PAGE_SIZE));
  const byStatus = stats?.listings?.by_status;

  return (
    <AppShell active="my-properties" navigateTo={navigateTo} title="My properties">
      <PageHeader
        title="My properties"
        subtitle="Manage the listings you've posted in the marketplace."
        actions={
          <>
            <button className="hm-btn hm-btn--ghost" onClick={() => { load(); loadStats(); }}>
              <RefreshCw size={15} /> Refresh
            </button>
            <button className="hm-btn" onClick={() => navigateTo("add-property")}>
              <Plus size={16} /> List a property
            </button>
          </>
        }
      />

      {stats?.properties && byStatus && (
        <div className="ls-stats" aria-label="Listing summary">
          <div className="ls-stat"><strong>{stats.properties.total}</strong><span>Total listings</span></div>
          <div className="ls-stat"><strong>{byStatus.available}</strong><span>Available</span></div>
          <div className="ls-stat"><strong>{byStatus.sold}</strong><span>Sold</span></div>
          <div className="ls-stat"><strong>{byStatus.rented}</strong><span>Rented / leased</span></div>
        </div>
      )}

      <Card className="ls-toolbar">
        <div className="ls-toolbar__row">
          <label className="pr-search">
            <Search size={16} aria-hidden="true" />
            <span className="hm-visually-hidden">Search my properties</span>
            <input
              type="search"
              value={q}
              onChange={(e) => { setQ(e.target.value.slice(0, 100)); setPage(1); }}
              placeholder="Search my listings…"
            />
          </label>
          <label className="hm-visually-hidden" htmlFor="mp-status">Availability</label>
          <select id="mp-status" className="hm-input pr-sort" value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Any availability</option>
            {STATUS_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
          <label className="hm-visually-hidden" htmlFor="mp-purpose">Purpose</label>
          <select id="mp-purpose" className="hm-input pr-sort" value={purpose}
            onChange={(e) => { setPurpose(e.target.value); setPage(1); }}>
            <option value="">Any purpose</option>
            {PURPOSE_OPTIONS.map((o) => <option key={o.key} value={o.key}>{PURPOSE_LABELS[o.key]}</option>)}
            <option value="use">Personal use (older listings)</option>
          </select>
          <label className="hm-visually-hidden" htmlFor="mp-sort">Sort</label>
          <select id="mp-sort" className="hm-input pr-sort" value={ordering}
            onChange={(e) => { setOrdering(e.target.value); setPage(1); }}>
            {SORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </div>
      </Card>

      {notice && (
        <div className={`hm-alert hm-alert--${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}
          style={{ marginTop: 16 }}>
          {notice.text}
        </div>
      )}

      <section style={{ marginTop: 20 }} aria-label="My listings">
        {state.status === "loading" && state.items.length === 0 ? (
          <ListSkeleton rows={4} />
        ) : state.status === "error" ? (
          <ErrorState message={state.error} onRetry={load} />
        ) : state.items.length === 0 ? (
          <EmptyState
            icon={Building2}
            title={filtered ? "No listings match" : "You haven't listed a property yet"}
            message={
              filtered
                ? "Try another search or clear the filters."
                : "Post a property and it's live in the Marketplace immediately. Verification and protection are optional."
            }
            action={
              filtered ? (
                <button className="hm-btn hm-btn--ghost"
                  onClick={() => { setQ(""); setStatus(""); setPurpose(""); setPage(1); }}>
                  Clear filters
                </button>
              ) : (
                <button className="hm-btn" onClick={() => navigateTo("add-property")}>
                  <Plus size={16} /> List a property
                </button>
              )
            }
          />
        ) : (
          <>
            <p className="pr-count" aria-live="polite">
              {state.count} {state.count === 1 ? "listing" : "listings"}
            </p>
            <ul className="ls-rows" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {state.items.map((p) => (
                <li className="ls-row" key={p.id}>
                  <button type="button" className="ls-row__media" onClick={() => navigateTo("property-details", p.id)}
                    aria-label={`View ${p.title}`}>
                    {p.image ? <PropertyImage property={p} /> : <Building2 size={28} aria-hidden="true" />}
                  </button>
                  <div className="ls-row__body">
                    <h3 className="ls-row__title">{p.title}</h3>
                    <div className="ls-row__meta">
                      <span>{propertyTypeLabel(p.property_type) || displayLabel(p.property_type_display)}</span>
                      <span>{PURPOSE_LABELS[p.purpose] || displayLabel(p.purpose_display)}</span>
                      <span>{[p.locality, p.city].filter(Boolean).join(", ") || p.location}</span>
                      <span>Listed {formatDate(p.created_at)}</span>
                    </div>
                    <div className="ls-row__badges">
                      <Price amount={p.price} className="ap-prop__price" />
                      <Badge status={p.status === "available" ? "active" : "neutral"}>
                        {STATUS_LABEL[p.status] || p.status}
                      </Badge>
                      {/* Verification is a separate, opt-in service: no badge until requested. */}
                      {p.verification_status !== "not_requested" && (
                        <Badge status={p.verification_status}>
                          {VERIFICATION_LABEL[p.verification_status] || "Verification"}
                        </Badge>
                      )}
                      {p.moderation_hold && <Badge status="warning">On hold: hidden from search</Badge>}
                      {services[p.id]?.assessment && (
                        <Badge status={services[p.id].assessment.status}>
                          {displayLabel(services[p.id].assessment.status_display)}
                        </Badge>
                      )}
                      {services[p.id]?.protection?.active && <Badge status="active">Protection active</Badge>}
                    </div>
                  </div>
                  <div className="ls-row__actions">
                    <label className="hm-visually-hidden" htmlFor={`mp-st-${p.id}`}>
                      Availability of {p.title}
                    </label>
                    <select
                      id={`mp-st-${p.id}`}
                      className="hm-input"
                      value={p.status}
                      disabled={busy === p.id}
                      onChange={(e) => changeStatus(p, e.target.value)}
                    >
                      {STATUS_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                    </select>
                    <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("property-details", p.id)}
                      aria-label={`View ${p.title}`}>
                      <Eye size={15} aria-hidden="true" /> View
                    </button>
                    <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("edit-property", p.id)}
                      aria-label={`Edit ${p.title}`}>
                      <Pencil size={15} aria-hidden="true" /> Edit
                    </button>
                    <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("verification", p.id)}
                      aria-label={`${p.verification_status === "not_requested" ? "Request verification" : "Verification"} for ${p.title}`}>
                      <BadgeCheck size={15} aria-hidden="true" />{" "}
                      {p.verification_status === "not_requested" ? "Request verification" : "Verification"}
                    </button>
                    {services[p.id]?.can_request_assessment && (
                      <button className="hm-btn hm-btn--ghost" onClick={() => setToAssess(p)} disabled={busy === p.id}
                        aria-label={`Request security assessment for ${p.title}`}>
                        <ClipboardCheck size={15} aria-hidden="true" /> Assessment
                      </button>
                    )}
                    <button className="hm-btn hm-btn--ghost" onClick={() => setToDelete(p)} disabled={busy === p.id}
                      aria-label={`Delete ${p.title}`}>
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={page} pageCount={pageCount} onChange={setPage} />
          </>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete this listing?"
        message={toDelete ? `"${toDelete.title}" will be removed from the marketplace permanently. This can't be undone.` : ""}
        confirmLabel="Delete listing"
        destructive
        busy={Boolean(toDelete) && busy === toDelete.id}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />

      <ConfirmDialog
        open={Boolean(toAssess)}
        title="Request a security assessment?"
        message={toAssess ? `The security team will contact you to schedule a visit to "${toAssess.title}". It's free; no payment is taken.` : ""}
        confirmLabel="Request assessment"
        busy={Boolean(toAssess) && busy === toAssess.id}
        onConfirm={confirmAssessment}
        onClose={() => setToAssess(null)}
      />
    </AppShell>
  );
}

export default MyProperties;
