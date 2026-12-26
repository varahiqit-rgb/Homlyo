import { useState } from "react";
import { FileText, RefreshCw, Search } from "lucide-react";

import Card, { PageHeader } from "../../components/ui/Card";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import VerificationChip from "../../components/ui/VerificationChip";
import { DOC_STATUS, verificationState } from "../../utils/verificationStatus";
import { ErrorState, ListSkeleton } from "../../components/ui/States";
import { errorMessageFrom } from "../../utils/apiErrors";
import {
  decideVerification,
  getProperty,
  getUser,
  listOwnerVerifications,
  listVerificationQueue,
  openDocument,
  reviewDocument,
} from "../adminApi";
import { AdminTable, Alert, Check, Drawer, KeyValues, ListBody, Pagination, Tabs } from "../components";
import { date, dateTime, humanize } from "../format";
import useAdminQuery from "../useAdminQuery";
import { PropertyWhatsAppFollowup, UserWhatsAppFollowup } from "../WhatsAppTemplateSection";

// Mirrors properties.views.VERIFICATION_TRANSITIONS (the server enforces it).
const DECISIONS = [
  { action: "start_review", label: "Start review", from: ["pending"] },
  { action: "documents_received", label: "Documents received", from: ["pending", "in_review"] },
  { action: "approve", label: "Approve", from: ["pending", "in_review"], tone: "success" },
  { action: "request_correction", label: "Request more information", from: ["pending", "in_review"], reason: true },
  { action: "reject", label: "Reject", from: ["pending", "in_review", "approved"], reason: true, tone: "danger" },
];
const DOC_STATUSES = ["uploaded", "received", "in_review", "verified", "needs_correction"];

export default function AdminVerifications() {
  const [tab, setTab] = useState("properties");
  return (
    <>
      <PageHeader
        title="Property and owner verification"
        subtitle="Legal review queue and owner identity checks. Every decision is audited and the owner is notified."
      />
      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { key: "properties", label: "Property verification" },
          { key: "owners", label: "Owner verification" },
        ]}
      />
      {tab === "properties" ? <PropertyQueue /> : <OwnerList />}
    </>
  );
}

function PropertyQueue() {
  const [filters, setFilters] = useState({ verification_status: "", q: "", page: 1 });
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const query = useAdminQuery(() => listVerificationQueue(filters), JSON.stringify(filters));
  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: 1 }));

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
          placeholder="Search title, city or owner e-mail"
          aria-label="Search verification queue"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="hm-select"
          aria-label="Verification state"
          value={filters.verification_status}
          onChange={(e) => setFilter("verification_status", e.target.value)}
        >
          <option value="">Awaiting decision</option>
          <option value="pending">Submitted</option>
          <option value="in_review">Under review</option>
          <option value="rejected">Rejected or more information required</option>
          <option value="approved">Approved</option>
        </select>
        <button className="hm-btn" type="submit"><Search size={15} /> Search</button>
        <span className="adm-toolbar__spacer" />
        <button type="button" className="hm-btn hm-btn--ghost" onClick={query.reload}>
          <RefreshCw size={15} /> Refresh
        </button>
      </form>
      <ListBody query={query} empty={{ title: "The queue is clear", message: "No properties are waiting for a decision." }}>
        {(rows) => (
          <>
            <AdminTable
              caption="Verification queue"
              rows={rows}
              onRowClick={(p) => setSelectedId(p.id)}
              columns={[
                {
                  key: "title",
                  label: "Property",
                  render: (p) => (
                    <>
                      <span className="adm-cell-main">{p.title}</span>
                      <span className="adm-cell-sub">{p.city}, {p.state}</span>
                    </>
                  ),
                },
                { key: "owner", label: "Owner", hideSm: true, render: (p) => p.owner?.email || "—" },
                { key: "document_count", label: "Docs", className: "adm-num", hideSm: true },
                { key: "verification_status", label: "State", render: (p) => <VerificationChip stateKey={verificationState(p)} /> },
                { key: "created_at", label: "Submitted", hideSm: true, render: (p) => date(p.created_at) },
              ]}
            />
            <Pagination page={filters.page} count={query.data?.count} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
          </>
        )}
      </ListBody>
      {selectedId && (
        <VerificationDrawer id={selectedId} onClose={() => setSelectedId(null)} onChanged={query.reload} />
      )}
    </Card>
  );
}

function VerificationDrawer({ id, onClose, onChanged }) {
  const detail = useAdminQuery(() => getProperty(id), `verify-${id}`);
  const [pending, setPending] = useState(null); // decision awaiting confirmation
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ tone: "", text: "" });
  const p = detail.data;

  const decide = async () => {
    setBusy(true);
    setMsg({ tone: "", text: "" });
    try {
      await decideVerification(id, pending.action, reason.trim());
      setMsg({ tone: "success", text: `${pending.label}: done. The owner has been notified.` });
      detail.reload();
      onChanged();
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err) });
    } finally {
      setBusy(false);
      setPending(null);
      setReason("");
    }
  };

  const review = async (doc, status, note) => {
    setMsg({ tone: "", text: "" });
    try {
      await reviewDocument(id, doc.id, status, note);
      detail.reload();
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err) });
    }
  };

  const open = async (doc) => {
    try {
      const url = await openDocument(doc.download_path);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err, "Unable to open this document.") });
    }
  };

  return (
    <Drawer open title={p?.title || "Verification"} subtitle={p?.owner?.email} onClose={onClose}>
      {detail.status === "loading" && !p && <ListSkeleton rows={4} />}
      {detail.status === "error" && <ErrorState message={errorMessageFrom(detail.error)} onRetry={detail.reload} />}
      {p && (
        <>
          <Alert tone={msg.tone || "info"}>{msg.text}</Alert>
          <section>
            <h3 className="adm-section-title">Status</h3>
            <KeyValues
              items={[
                ["State", <VerificationChip key="s" stateKey={verificationState(p, p.documents)} />],
                ["Verified on", dateTime(p.verified_at)],
                ["Last reason", p.rejection_reason || "—"],
                ["Owner account verified", <Check key="o" ok={p.owner?.is_verified} />],
                ["Owner e-mail / phone OTP", <span key="otp"><Check ok={p.owner?.email_verified} yes="E-mail" no="E-mail" /> <Check ok={p.owner?.phone_verified} yes="Phone" no="Phone" /></span>],
              ]}
            />
          </section>
          <section>
            <h3 className="adm-section-title">Documents</h3>
            {!p.documents.length && <p className="adm-note">The owner has not uploaded any documents yet.</p>}
            <ul className="ap-list">
              {p.documents.map((doc) => (
                <DocumentRow key={doc.id} doc={doc} onOpen={open} onReview={review} />
              ))}
            </ul>
          </section>
          <PropertyWhatsAppFollowup property={p} />
          <section>
            <h3 className="adm-section-title">Decision</h3>
            <div className="adm-actions">
              {DECISIONS.map((d) => (
                <button
                  key={d.action}
                  className={`hm-btn${d.tone === "success" ? " hm-btn--success" : d.tone === "danger" ? " hm-btn--danger" : " hm-btn--ghost"}`}
                  disabled={busy || !d.from.includes(p.verification_status)}
                  onClick={() => setPending(d)}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <p className="adm-note">Only the transitions allowed from the current state are enabled.</p>
          </section>
        </>
      )}
      <ConfirmDialog
        open={Boolean(pending)}
        title={pending ? `${pending.label}?` : ""}
        message={pending?.reason ? "The reason is shared with the owner." : "The owner will be notified by e-mail."}
        requireReason={Boolean(pending?.reason)}
        reason={reason}
        onReasonChange={setReason}
        destructive={pending?.tone === "danger"}
        confirmLabel={pending?.label}
        busy={busy}
        onConfirm={decide}
        onClose={() => {
          if (busy) return;
          setPending(null);
          setReason("");
        }}
      />
    </Drawer>
  );
}

function DocumentRow({ doc, onOpen, onReview }) {
  const [status, setStatus] = useState(doc.status);
  const [note, setNote] = useState(doc.reviewer_note || "");
  const dirty = status !== doc.status || note !== (doc.reviewer_note || "");
  return (
    <li className="ap-listrow" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
      <div className="ap-listrow__icon"><FileText size={18} /></div>
      <div className="ap-listrow__body" style={{ minWidth: 180 }}>
        <strong>{humanize(doc.doc_type)}</strong>
        <small>{doc.original_name || "document"} · {date(doc.created_at)}</small>
      </div>
      <button className="hm-btn hm-btn--ghost" onClick={() => onOpen(doc)}>Open</button>
      <div className="adm-actions" style={{ width: "100%", marginTop: 8 }}>
        <select className="hm-select" aria-label="Document status" style={{ width: "auto" }} value={status} onChange={(e) => setStatus(e.target.value)}>
          {DOC_STATUSES.map((s) => <option key={s} value={s}>{DOC_STATUS[s]?.label || humanize(s)}</option>)}
        </select>
        <input
          className="hm-input"
          style={{ flex: "1 1 160px", width: "auto" }}
          placeholder="Note for the owner (optional)"
          aria-label="Reviewer note"
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <button className="hm-btn" disabled={!dirty} onClick={() => onReview(doc, status, note)}>Save</button>
      </div>
    </li>
  );
}

function OwnerList() {
  const [filters, setFilters] = useState({ state: "", q: "", page: 1 });
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null); // owner row from the list
  const query = useAdminQuery(() => listOwnerVerifications(filters), JSON.stringify(filters));
  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: 1 }));

  return (
    <Card>
      <p className="adm-note" style={{ marginTop: 0, marginBottom: 12 }}>
        An owner is fully verified when their e-mail and phone OTPs are confirmed and at least one identity
        document has been verified by the legal team. OTP proofs can only be completed by the owner.
      </p>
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
          placeholder="Search owner name or e-mail"
          aria-label="Search owners"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="hm-select" aria-label="Owner state" value={filters.state} onChange={(e) => setFilter("state", e.target.value)}>
          <option value="">All owners</option>
          <option value="pending">Verification incomplete</option>
          <option value="verified">Fully verified</option>
        </select>
        <button className="hm-btn" type="submit"><Search size={15} /> Search</button>
      </form>
      <ListBody query={query} empty={{ title: "No property owners found" }}>
        {(rows) => (
          <>
            <AdminTable
              caption="Owner verification"
              rows={rows}
              onRowClick={(o) => setSelected(o)}
              columns={[
                {
                  key: "name",
                  label: "Owner",
                  render: (o) => (
                    <>
                      <span className="adm-cell-main">{o.name || "—"}</span>
                      <span className="adm-cell-sub">{o.email}</span>
                    </>
                  ),
                },
                { key: "email_verified", label: "E-mail OTP", render: (o) => <Check ok={o.email_verified} /> },
                { key: "phone_verified", label: "Phone OTP", render: (o) => <Check ok={o.phone_verified} /> },
                {
                  key: "identity",
                  label: "Identity docs",
                  render: (o) => `${o.identity_docs_verified}/${o.identity_docs} verified`,
                },
                {
                  key: "ownership",
                  label: "Ownership docs",
                  hideSm: true,
                  render: (o) => `${o.ownership_docs_verified}/${o.ownership_docs} verified`,
                },
                {
                  key: "properties",
                  label: "Listings",
                  hideSm: true,
                  render: (o) => `${o.verified_property_count}/${o.property_count} verified`,
                },
              ]}
            />
            <Pagination page={filters.page} count={query.data?.count} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
          </>
        )}
      </ListBody>
      {selected && <OwnerDrawer owner={selected} onClose={() => setSelected(null)} />}
    </Card>
  );
}

/**
 * Owner detail from the existing, audited GET /api/admin/users/{id}/ (full
 * phone only here; the owner list keeps it masked). `owner` is the list row,
 * used for the title and document counts while the record loads.
 */
function OwnerDrawer({ owner, onClose }) {
  const detail = useAdminQuery(() => getUser(owner.id), `owner-${owner.id}`);
  const u = detail.data;
  return (
    <Drawer open title={u?.name || owner.name || owner.email || "Owner"} subtitle={u?.email || owner.email} onClose={onClose}>
      {detail.status === "loading" && !u && <ListSkeleton rows={4} />}
      {detail.status === "error" && (
        <ErrorState message={errorMessageFrom(detail.error, "Unable to load this owner.")} onRetry={detail.reload} />
      )}
      {detail.status !== "loading" && detail.status !== "error" && !u && (
        <p className="adm-note">No account details were returned for this owner.</p>
      )}
      {u && (
        <>
          <section>
            <h3 className="adm-section-title">Owner</h3>
            <KeyValues
              items={[
                ["Name", u.name || "—"],
                ["E-mail", u.email],
                ["Phone", <span key="m" className="adm-mono">{u.mobile || "—"}</span>],
                ["Account verified", <Check key="v" ok={u.is_verified} />],
                ["E-mail OTP", <Check key="e" ok={u.email_verified} />],
                ["Phone OTP", <Check key="p" ok={u.phone_verified} />],
                ["Account active", <Check key="a" ok={u.is_active} />],
              ]}
            />
          </section>
          <section>
            <h3 className="adm-section-title">Verification documents</h3>
            <KeyValues
              items={[
                ["Identity docs", `${owner.identity_docs_verified ?? 0}/${owner.identity_docs ?? 0} verified`],
                ["Ownership docs", `${owner.ownership_docs_verified ?? 0}/${owner.ownership_docs ?? 0} verified`],
                ["Listings", `${owner.verified_property_count ?? 0}/${owner.property_count ?? 0} verified`],
              ]}
            />
            {u.recent_properties?.length > 0 && (
              <ul className="ap-list" style={{ marginTop: 12 }}>
                {u.recent_properties.map((rp) => (
                  <li key={rp.id} className="ap-listrow">
                    <div className="ap-listrow__body">
                      <strong>{rp.title}</strong>
                      <small>{rp.city} · {date(rp.created_at)}</small>
                    </div>
                    <VerificationChip stateKey={verificationState(rp)} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <UserWhatsAppFollowup user={u} />
        </>
      )}
    </Drawer>
  );
}
