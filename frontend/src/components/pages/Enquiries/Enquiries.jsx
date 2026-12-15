import { useCallback, useEffect, useRef, useState } from "react";
import { Building2, CheckCheck, Inbox, MailOpen, RefreshCw, Search, Send, XCircle } from "lucide-react";

import "../Properties/Properties.css";
import "../../listings/listings.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import Badge from "../../ui/Badge";
import Pagination from "../../listings/Pagination";
import { EmptyState, ErrorState, ListSkeleton } from "../../ui/States";

import { getEnquiries, getEnquiryCounts, setEnquiryStatus } from "../../../api/propertyApi";
import { asList, formatDateTime } from "../../../utils/format";
import { errorMessageFrom } from "../../../utils/apiErrors";
import { displayLabel } from "../../../utils/displayLabel";

const PAGE_SIZE = 10;

const BOXES = [
  { key: "received", label: "Received", Icon: Inbox },
  { key: "sent", label: "Sent", Icon: Send },
];
const STATUS_FILTERS = [
  { key: "", label: "All" },
  { key: "new", label: "New" },
  { key: "read", label: "Read" },
  { key: "closed", label: "Closed" },
];
const STATUS_BADGE = { new: "pending", read: "neutral", closed: "completed" };

/**
 * ENQUIRIES - stored "contact owner" messages (GET /api/properties/enquiries/).
 * Received = enquiries about the user's own listings; Sent = enquiries the
 * user sent to other owners. The API only returns the caller's own
 * enquiries and shows display names only (no e-mail / phone). Only the
 * recipient can mark an enquiry read or closed.
 */
function Enquiries({ navigateTo }) {
  const [box, setBox] = useState("received");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ status: "loading", items: [], count: 0, error: "" });
  const [counts, setCounts] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setState((s) => ({ ...s, status: "loading", error: "" }));
    const params = new URLSearchParams({ box, page_size: String(PAGE_SIZE) });
    if (status) params.set("status", status);
    if (q.trim()) params.set("q", q.trim());
    if (page > 1) params.set("page", String(page));
    try {
      const data = await getEnquiries(params.toString());
      if (mine !== seq.current) return;
      const rows = asList(data);
      setState({ status: "ready", items: rows, count: data?.count ?? rows.length, error: "" });
    } catch (err) {
      if (mine !== seq.current) return;
      if (err?.status === 404 && page > 1) {
        setPage(1);
        return;
      }
      setState({ status: "error", items: [], count: 0, error: err?.message || "Unable to load enquiries." });
    }
  }, [box, status, q, page]);

  const loadCounts = useCallback(() => {
    getEnquiryCounts().then(setCounts).catch(() => setCounts(null));
  }, []);

  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  const switchBox = (key) => {
    setBox(key);
    setStatus("");
    setPage(1);
  };

  const update = async (enquiry, next) => {
    setBusy(enquiry.id);
    setNotice(null);
    try {
      const saved = await setEnquiryStatus(enquiry.id, next);
      setState((s) => ({
        ...s,
        items: s.items.map((e) => (e.id === enquiry.id ? { ...e, ...saved } : e)),
      }));
      setNotice({ kind: "success", text: next === "closed" ? "Enquiry closed." : `Enquiry marked ${next}.` });
      loadCounts();
    } catch (err) {
      setNotice({ kind: "error", text: errorMessageFrom(err, "Couldn't update the enquiry.") });
    } finally {
      setBusy(null);
    }
  };

  const filtered = Boolean(status || q);
  const pageCount = Math.max(1, Math.ceil(state.count / PAGE_SIZE));
  const boxCount = (key) => (counts ? counts[key] : undefined);

  return (
    <AppShell active="enquiries" navigateTo={navigateTo} title="Enquiries">
      <PageHeader
        title="Enquiries"
        subtitle="Messages about your listings, and enquiries you've sent to other owners."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={() => { load(); loadCounts(); }}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      <Card className="ls-toolbar">
        <div className="ls-tabs" role="group" aria-label="Enquiry box">
          {BOXES.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              className={`ls-tab${box === key ? " is-active" : ""}`}
              aria-pressed={box === key}
              onClick={() => switchBox(key)}
            >
              <Icon size={14} aria-hidden="true" /> {label}
              {typeof boxCount(key) === "number" && <span className="ls-tab__count">{boxCount(key)}</span>}
            </button>
          ))}
        </div>
        <div className="ls-toolbar__row">
          <div className="pr-chips" role="group" aria-label="Filter by status">
            {STATUS_FILTERS.map((s) => (
              <button
                key={s.key || "all"}
                type="button"
                className={`pr-chip${status === s.key ? " is-active" : ""}`}
                aria-pressed={status === s.key}
                onClick={() => { setStatus(s.key); setPage(1); }}
              >
                {s.label}
                {s.key === "new" && box === "received" && counts?.received_new ? ` (${counts.received_new})` : ""}
              </button>
            ))}
          </div>
          <label className="pr-search">
            <Search size={16} aria-hidden="true" />
            <span className="hm-visually-hidden">Search enquiries</span>
            <input
              type="search"
              value={q}
              onChange={(e) => { setQ(e.target.value.slice(0, 100)); setPage(1); }}
              placeholder="Search by property or message…"
            />
          </label>
        </div>
      </Card>

      {notice && (
        <div className={`hm-alert hm-alert--${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}
          style={{ marginTop: 16 }}>
          {notice.text}
        </div>
      )}

      <section style={{ marginTop: 20 }} aria-label={box === "received" ? "Received enquiries" : "Sent enquiries"}>
        {state.status === "loading" && state.items.length === 0 ? (
          <ListSkeleton rows={4} />
        ) : state.status === "error" ? (
          <ErrorState message={state.error} onRetry={load} />
        ) : state.items.length === 0 ? (
          <EmptyState
            icon={box === "received" ? Inbox : Send}
            title={
              filtered ? "No enquiries match" : box === "received" ? "No enquiries received yet" : "You haven't sent any enquiries"
            }
            message={
              filtered
                ? "Try another status or search."
                : box === "received"
                ? "When someone contacts you about one of your listings, it appears here."
                : "Use “Contact owner” on a property page to ask about a listing."
            }
            action={
              filtered ? (
                <button className="hm-btn hm-btn--ghost" onClick={() => { setStatus(""); setQ(""); setPage(1); }}>
                  Clear filters
                </button>
              ) : box === "sent" ? (
                <button className="hm-btn" onClick={() => navigateTo("marketplace")}>Browse the marketplace</button>
              ) : (
                <button className="hm-btn" onClick={() => navigateTo("my-properties")}>View my properties</button>
              )
            }
          />
        ) : (
          <>
            <p className="pr-count" aria-live="polite">
              {state.count} {state.count === 1 ? "enquiry" : "enquiries"}
            </p>
            <ul className="ls-rows" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {state.items.map((e) => (
                <li key={e.id} className="ls-row enq-row">
                  <div className="ls-row__body">
                    <h3 className="ls-row__title">
                      {e.property ? (
                        <button type="button" className="au-link-btn"
                          onClick={() => navigateTo("property-details", e.property.id)}>
                          {e.property_title}
                        </button>
                      ) : (
                        <>
                          {e.property_title}{" "}
                          <span className="pr-meta" style={{ textTransform: "none" }}>(listing removed)</span>
                        </>
                      )}
                    </h3>
                    <div className="ls-row__meta">
                      <span>
                        {e.direction === "received" ? `From ${e.sender_name}` : `To ${e.recipient_name}`}
                      </span>
                      <time dateTime={e.created_at}>{formatDateTime(e.created_at)}</time>
                      {e.property?.city && <span><Building2 size={13} aria-hidden="true" /> {e.property.city}</span>}
                    </div>
                    <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{e.message}</p>
                  </div>
                  <div className="ls-row__actions">
                    <Badge status={STATUS_BADGE[e.status] || "neutral"}>{displayLabel(e.status_display) || e.status}</Badge>
                    {e.direction === "received" && e.status === "new" && (
                      <button className="hm-btn hm-btn--ghost" disabled={busy === e.id} onClick={() => update(e, "read")}>
                        <MailOpen size={15} aria-hidden="true" /> Mark read
                      </button>
                    )}
                    {e.direction === "received" && e.status !== "closed" && (
                      <button className="hm-btn hm-btn--ghost" disabled={busy === e.id} onClick={() => update(e, "closed")}>
                        <CheckCheck size={15} aria-hidden="true" /> Close
                      </button>
                    )}
                    {e.direction === "received" && e.status === "closed" && (
                      <button className="hm-btn hm-btn--ghost" disabled={busy === e.id} onClick={() => update(e, "read")}>
                        <XCircle size={15} aria-hidden="true" /> Reopen
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={page} pageCount={pageCount} onChange={setPage} />
          </>
        )}
      </section>
    </AppShell>
  );
}

export default Enquiries;
