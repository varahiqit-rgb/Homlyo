import { useState } from "react";
import { FileText, RefreshCw, Search, Trash2 } from "lucide-react";

import Card, { PageHeader } from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import StatusBadge from "../../components/ui/StatusBadge";
import { ErrorState, ListSkeleton } from "../../components/ui/States";
import { errorMessageFrom } from "../../utils/apiErrors";
import { deleteProperty, getProperty, listProperties, openDocument, updateProperty } from "../adminApi";
import { AdminTable, Alert, Check, Drawer, KeyValues, ListBody, Pagination } from "../components";
import { date, dateTime, humanize, money } from "../format";
import { propertyTypeLabel } from "../../constants/finder";
import useAdminQuery from "../useAdminQuery";
import { PropertyWhatsAppFollowup } from "../WhatsAppTemplateSection";

const VERIFICATION = ["pending", "in_review", "approved", "rejected"];
const LISTING = ["available", "sold", "rented"];

export default function AdminProperties({ navigateTo }) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({
    q: "", verification_status: "", status: "", purpose: "", ordering: "newest", page: 1,
  });
  const [selectedId, setSelectedId] = useState(null);
  const query = useAdminQuery(() => listProperties(filters), JSON.stringify(filters));
  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: 1 }));

  return (
    <>
      <PageHeader
        title="Property management"
        subtitle="Every listing on the marketplace, with owner and verification state."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={query.reload}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />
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
            aria-label="Search properties"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="hm-select" aria-label="Verification" value={filters.verification_status} onChange={(e) => setFilter("verification_status", e.target.value)}>
            <option value="">Any verification</option>
            {VERIFICATION.map((v) => <option key={v} value={v}>{humanize(v)}</option>)}
          </select>
          <select className="hm-select" aria-label="Listing status" value={filters.status} onChange={(e) => setFilter("status", e.target.value)}>
            <option value="">Any listing status</option>
            {LISTING.map((v) => <option key={v} value={v}>{humanize(v)}</option>)}
          </select>
          <select className="hm-select" aria-label="Purpose" value={filters.purpose} onChange={(e) => setFilter("purpose", e.target.value)}>
            <option value="">Any purpose</option>
            <option value="sale">Sale</option>
            <option value="rent">Rent</option>
            <option value="lease">Lease</option>
          </select>
          <select className="hm-select" aria-label="Sort" value={filters.ordering} onChange={(e) => setFilter("ordering", e.target.value)}>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="updated">Recently updated</option>
            <option value="price_desc">Price: high to low</option>
            <option value="price_asc">Price: low to high</option>
          </select>
          <button className="hm-btn" type="submit"><Search size={15} /> Search</button>
        </form>

        <ListBody query={query} empty={{ title: "No properties match these filters" }}>
          {(rows) => (
            <>
              <AdminTable
                caption="Properties"
                rows={rows}
                onRowClick={(p) => setSelectedId(p.id)}
                columns={[
                  {
                    key: "title",
                    label: "Property",
                    render: (p) => (
                      <>
                        <span className="adm-cell-main">{p.title}</span>
                        <span className="adm-cell-sub">{p.city}, {p.state} · {propertyTypeLabel(p.property_type) || humanize(p.property_type)}</span>
                      </>
                    ),
                  },
                  {
                    key: "owner",
                    label: "Owner",
                    hideSm: true,
                    render: (p) => (
                      <>
                        <span>{p.owner?.name || "—"}</span>
                        <span className="adm-cell-sub">{p.owner?.email}</span>
                      </>
                    ),
                  },
                  { key: "price", label: "Price", className: "adm-num", render: (p) => money(p.price) },
                  { key: "status", label: "Listing", render: (p) => <Badge status={p.status === "available" ? "active" : "neutral"}>{humanize(p.status)}</Badge> },
                  { key: "verification_status", label: "Verification", render: (p) => <StatusBadge status={p.verification_status} /> },
                  { key: "document_count", label: "Docs", className: "adm-num", hideSm: true },
                  { key: "created_at", label: "Listed", hideSm: true, render: (p) => date(p.created_at) },
                ]}
              />
              <Pagination page={filters.page} count={query.data?.count} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
            </>
          )}
        </ListBody>
      </Card>

      {selectedId && (
        <PropertyDrawer
          id={selectedId}
          navigateTo={navigateTo}
          onClose={() => setSelectedId(null)}
          onChanged={query.reload}
        />
      )}
    </>
  );
}

export function PropertyDocuments({ documents, onError }) {
  const open = async (doc) => {
    try {
      const url = await openDocument(doc.download_path);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      onError?.(errorMessageFrom(err, "Unable to open this document."));
    }
  };
  if (!documents?.length) return <p className="adm-note">No documents uploaded.</p>;
  return (
    <ul className="ap-list">
      {documents.map((doc) => (
        <li key={doc.id} className="ap-listrow">
          <div className="ap-listrow__icon"><FileText size={18} /></div>
          <div className="ap-listrow__body">
            <strong>{humanize(doc.doc_type)}</strong>
            <small>{doc.original_name || "document"} · {date(doc.created_at)}</small>
            {doc.reviewer_note && <small>Note: {doc.reviewer_note}</small>}
          </div>
          <StatusBadge status={doc.status} />
          <button className="hm-btn hm-btn--ghost" onClick={() => open(doc)}>Open</button>
        </li>
      ))}
    </ul>
  );
}

function PropertyDrawer({ id, navigateTo, onClose, onChanged }) {
  const detail = useAdminQuery(() => getProperty(id), `property-${id}`);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [msg, setMsg] = useState({ tone: "", text: "" });
  const p = detail.data;

  const setStatus = async (status) => {
    setBusy(true);
    setMsg({ tone: "", text: "" });
    try {
      await updateProperty(id, { status });
      setMsg({ tone: "success", text: "Listing status updated." });
      detail.reload();
      onChanged();
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await deleteProperty(id);
      onChanged();
      onClose();
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err) });
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  return (
    <Drawer open title={p?.title || "Property"} subtitle={p ? `${p.city}, ${p.state}` : ""} onClose={onClose}>
      {detail.status === "loading" && !p && <ListSkeleton rows={4} />}
      {detail.status === "error" && <ErrorState message={errorMessageFrom(detail.error)} onRetry={detail.reload} />}
      {p && (
        <>
          <Alert tone={msg.tone || "info"}>{msg.text}</Alert>
          <section>
            <h3 className="adm-section-title">Listing</h3>
            <KeyValues
              items={[
                ["Type", `${propertyTypeLabel(p.property_type) || humanize(p.property_type)} · ${humanize(p.purpose)}`],
                ["Price", money(p.price)],
                ["Address", [p.location, p.locality, p.city, p.state, p.pincode].filter(Boolean).join(", ")],
                ["Size", `${p.area} sq ft · ${p.bedrooms} bed · ${p.bathrooms} bath`],
                ["Listing status", humanize(p.status)],
                ["Listed", dateTime(p.created_at)],
                ["Updated", dateTime(p.updated_at)],
              ]}
            />
            <p className="adm-note" style={{ whiteSpace: "pre-wrap" }}>{p.description}</p>
          </section>
          <section>
            <h3 className="adm-section-title">Owner</h3>
            {p.owner ? (
              <KeyValues
                items={[
                  ["Name", p.owner.name || "—"],
                  ["E-mail", p.owner.email],
                  ["Phone", <span key="m" className="adm-mono">{p.owner.mobile || "—"}</span>],
                  ["Account verified", <Check key="v" ok={p.owner.is_verified} />],
                  ["Account active", <Check key="a" ok={p.owner.is_active} />],
                ]}
              />
            ) : (
              <p className="adm-note">No owner on record.</p>
            )}
          </section>
          <PropertyWhatsAppFollowup property={p} />
          <section>
            <h3 className="adm-section-title">Verification</h3>
            <KeyValues
              items={[
                ["State", <StatusBadge key="s" status={p.verification_status} />],
                ["Verified on", dateTime(p.verified_at)],
                ["Reason", p.rejection_reason || "—"],
              ]}
            />
            <div className="adm-actions" style={{ marginTop: 10 }}>
              <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("admin/verifications")}>
                Open verification queue
              </button>
            </div>
          </section>
          <section>
            <h3 className="adm-section-title">Documents</h3>
            <PropertyDocuments documents={p.documents} onError={(text) => setMsg({ tone: "error", text })} />
          </section>
          <section>
            <h3 className="adm-section-title">Manage listing</h3>
            <div className="adm-actions">
              {LISTING.map((s) => (
                <button
                  key={s}
                  className="hm-btn hm-btn--ghost"
                  disabled={busy || p.status === s}
                  onClick={() => setStatus(s)}
                >
                  Mark {s}
                </button>
              ))}
              <span className="adm-toolbar__spacer" />
              <button className="hm-btn hm-btn--danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
                <Trash2 size={15} /> Delete listing
              </button>
            </div>
          </section>
        </>
      )}
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this listing?"
        message="The listing, its photos and its verification documents are removed permanently. This cannot be undone."
        confirmLabel="Delete"
        destructive
        busy={busy}
        onConfirm={remove}
        onClose={() => !busy && setConfirmDelete(false)}
      />
    </Drawer>
  );
}
