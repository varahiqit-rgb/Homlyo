import { useState } from "react";
import { RefreshCw, Search } from "lucide-react";

import Card, { PageHeader } from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import { getEnquiries, setEnquiryStatus } from "../../api/propertyApi";
import { errorMessageFrom } from "../../utils/apiErrors";
import { AdminTable, Alert, Drawer, KeyValues, ListBody, Pagination, Tabs } from "../components";
import { dateTime } from "../format";
import useAdminQuery from "../useAdminQuery";
import { displayLabel } from "../../utils/displayLabel";

const PAGE_SIZE = 20;
const STATUSES = [
  { key: "", label: "All" },
  { key: "new", label: "New" },
  { key: "read", label: "Read" },
  { key: "closed", label: "Closed" },
];
const BADGE = { new: "pending", read: "neutral", closed: "completed" };

/**
 * LISTING ENQUIRIES - every member-to-owner "Contact owner" message
 * (GET /api/properties/enquiries/?scope=all; the server allows the scope
 * only for administrators). Display names only, as for the members
 * themselves. Admins can change the status for moderation.
 */
export default function AdminListingEnquiries() {
  const [filters, setFilters] = useState({ status: "", q: "", page: 1 });
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const query = useAdminQuery(() => {
    const p = new URLSearchParams({ scope: "all", page_size: String(PAGE_SIZE) });
    if (filters.status) p.set("status", filters.status);
    if (filters.q) p.set("q", filters.q);
    if (filters.page > 1) p.set("page", String(filters.page));
    return getEnquiries(p.toString());
  }, JSON.stringify(filters));
  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: 1 }));

  return (
    <>
      <PageHeader
        title="Listing enquiries"
        subtitle="Messages members sent to listing owners through “Contact owner”."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={query.reload}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />
      <Tabs
        active={filters.status}
        onChange={(status) => setFilter("status", status)}
        tabs={STATUSES.map((s) => ({ key: s.key, label: s.label }))}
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
            placeholder="Search listing title or message"
            aria-label="Search listing enquiries"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="hm-btn" type="submit"><Search size={15} /> Search</button>
        </form>
        <ListBody query={query} empty={{ title: "No listing enquiries here" }}>
          {(rows) => (
            <>
              <AdminTable
                caption="Listing enquiries"
                rows={rows}
                onRowClick={(e) => setSelected(e)}
                columns={[
                  {
                    key: "property_title",
                    label: "Listing",
                    render: (e) => (
                      <>
                        <span className="adm-cell-main">{e.property?.title || e.property_title}</span>
                        {!e.property && <span className="adm-cell-sub">Listing removed</span>}
                      </>
                    ),
                  },
                  {
                    key: "sender_name",
                    label: "From → To",
                    render: (e) => (
                      <span className="adm-cell-sub">{e.sender_name} → {e.recipient_name}</span>
                    ),
                  },
                  { key: "message", label: "Message", hideSm: true, render: (e) => e.message },
                  { key: "status", label: "Status", render: (e) => <Badge status={BADGE[e.status]}>{displayLabel(e.status_display)}</Badge> },
                  { key: "created_at", label: "Sent", hideSm: true, render: (e) => dateTime(e.created_at) },
                ]}
              />
              <Pagination
                page={filters.page}
                pageSize={PAGE_SIZE}
                count={query.data?.count}
                onChange={(page) => setFilters((f) => ({ ...f, page }))}
              />
            </>
          )}
        </ListBody>
      </Card>
      {selected && (
        <ListingEnquiryDrawer
          enquiry={selected}
          onClose={() => setSelected(null)}
          onChanged={(next) => {
            setSelected(next);
            query.reload();
          }}
        />
      )}
    </>
  );
}

function ListingEnquiryDrawer({ enquiry: e, onClose, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ tone: "", text: "" });

  const update = async (status) => {
    setBusy(true);
    setMsg({ tone: "", text: "" });
    try {
      const next = await setEnquiryStatus(e.id, status);
      setMsg({ tone: "success", text: "Status updated." });
      onChanged(next);
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open title={e.property?.title || e.property_title} subtitle="Listing enquiry" onClose={onClose}>
      <KeyValues
        items={[
          ["From", e.sender_name],
          ["To (owner)", e.recipient_name],
          ["Status", displayLabel(e.status_display)],
          ["Sent", dateTime(e.created_at)],
          ["Read", dateTime(e.read_at)],
        ]}
      />
      <p className="adm-note" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{e.message}</p>
      {msg.text && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="adm-actions">
        {["new", "read", "closed"].filter((s) => s !== e.status).map((s) => (
          <button key={s} className="hm-btn hm-btn--ghost" disabled={busy} onClick={() => update(s)}>
            Mark {s}
          </button>
        ))}
      </div>
    </Drawer>
  );
}
