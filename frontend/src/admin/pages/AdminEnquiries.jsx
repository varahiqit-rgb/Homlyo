import { useState } from "react";
import { Mail, Phone, RefreshCw, Search } from "lucide-react";

import Card, { PageHeader } from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import { ErrorState, ListSkeleton } from "../../components/ui/States";
import { errorMessageFrom } from "../../utils/apiErrors";
import { getEnquiry, listEnquiries, updateEnquiry } from "../adminApi";
import { AdminTable, Alert, Drawer, KeyValues, ListBody, Pagination, Tabs } from "../components";
import { dateTime } from "../format";
import useAdminQuery from "../useAdminQuery";
import { displayLabel } from "../../utils/displayLabel";
import { formatPhone, telHref } from "../../utils/telLink";

const STATUSES = [
  { key: "new", label: "New" },
  { key: "contacted", label: "Contacted" },
  { key: "closed", label: "Closed" },
];
const INTERESTS = [
  ["property_security", "Property Protection plan"],
  ["legal_verification", "Property Verification"],
  ["residential", "Residential"],
  ["commercial", "Commercial"],
  ["land", "Land / Plot"],
  ["other", "Other"],
];

export default function AdminEnquiries() {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ status: "", interest: "", q: "", page: 1 });
  const [selectedId, setSelectedId] = useState(null);
  const query = useAdminQuery(() => listEnquiries(filters), JSON.stringify(filters));
  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: 1 }));
  const counts = query.data?.counts || {};

  return (
    <>
      <PageHeader
        title="Enquiry management"
        subtitle="Leads from the website enquiry form. Move each one from new to contacted to closed."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={query.reload}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />
      <Tabs
        active={filters.status}
        onChange={(status) => setFilter("status", status)}
        tabs={[
          { key: "", label: "All", count: Object.values(counts).reduce((a, b) => a + b, 0) },
          ...STATUSES.map((s) => ({ key: s.key, label: s.label, count: counts[s.key] || 0 })),
        ]}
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
            placeholder="Search name, e-mail or phone"
            aria-label="Search enquiries"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="hm-select" aria-label="Interest" value={filters.interest} onChange={(e) => setFilter("interest", e.target.value)}>
            <option value="">Any interest</option>
            {INTERESTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button className="hm-btn" type="submit"><Search size={15} /> Search</button>
        </form>
        <ListBody query={query} empty={{ title: "No enquiries here" }}>
          {(rows) => (
            <>
              <AdminTable
                caption="Enquiries"
                rows={rows}
                onRowClick={(e) => setSelectedId(e.id)}
                columns={[
                  {
                    key: "full_name",
                    label: "From",
                    render: (e) => (
                      <>
                        <span className="adm-cell-main">{e.full_name}</span>
                        <span className="adm-cell-sub adm-mono">{formatPhone(e.phone)}</span>
                      </>
                    ),
                  },
                  { key: "interest", label: "Interest", render: (e) => displayLabel(e.interest_display) },
                  { key: "message", label: "Message", hideSm: true, render: (e) => e.message || "—" },
                  { key: "status", label: "Status", render: (e) => <Badge status={e.status} /> },
                  { key: "created_at", label: "Received", hideSm: true, render: (e) => dateTime(e.created_at) },
                ]}
              />
              <Pagination page={filters.page} count={query.data?.count} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
            </>
          )}
        </ListBody>
      </Card>
      {selectedId && (
        <EnquiryDrawer id={selectedId} onClose={() => setSelectedId(null)} onChanged={query.reload} />
      )}
    </>
  );
}

function EnquiryDrawer({ id, onClose, onChanged }) {
  // Full contact details are only loaded here (the server audits the view).
  const detail = useAdminQuery(() => getEnquiry(id), `enquiry-${id}`);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ tone: "", text: "" });
  const e = detail.data;

  const setStatus = async (status) => {
    setBusy(true);
    setMsg({ tone: "", text: "" });
    try {
      await updateEnquiry(id, status);
      setMsg({ tone: "success", text: "Status updated." });
      detail.reload();
      onChanged();
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open title={e?.full_name || "Enquiry"} subtitle={displayLabel(e?.interest_display)} onClose={onClose}>
      {detail.status === "loading" && !e && <ListSkeleton rows={3} />}
      {detail.status === "error" && <ErrorState message={errorMessageFrom(detail.error)} onRetry={detail.reload} />}
      {e && (
        <>
          <Alert tone={msg.tone || "info"}>{msg.text}</Alert>
          <section>
            <h3 className="adm-section-title">Contact</h3>
            <KeyValues
              items={[
                ["Name", e.full_name],
                ["Phone", telHref(e.phone)
                  ? <a key="p" href={telHref(e.phone)} className="adm-mono"><Phone size={13} /> {formatPhone(e.phone)}</a>
                  : e.phone || "—"],
                ["E-mail", e.email ? <a key="m" href={`mailto:${e.email}`}><Mail size={13} /> {e.email}</a> : "—"],
                ["Interest", displayLabel(e.interest_display)],
                ["Received", dateTime(e.created_at)],
                ["Status", <Badge key="s" status={e.status} />],
              ]}
            />
          </section>
          <section>
            <h3 className="adm-section-title">Message</h3>
            <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{e.message || "No message."}</p>
          </section>
          <section>
            <h3 className="adm-section-title">Update status</h3>
            <div className="adm-actions">
              {STATUSES.map((s) => (
                <button
                  key={s.key}
                  className={`hm-btn${e.status === s.key ? "" : " hm-btn--ghost"}`}
                  disabled={busy || e.status === s.key}
                  onClick={() => setStatus(s.key)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </section>
        </>
      )}
    </Drawer>
  );
}
