import { useState } from "react";
import { RefreshCw } from "lucide-react";

import Card, { PageHeader } from "../../components/ui/Card";
import { adminGetCallbacks, adminUpdateCallback } from "../../api/platformApi";
import { errorMessageFrom } from "../../utils/apiErrors";
import { AdminTable, Alert, Drawer, KeyValues, ListBody, Pagination, Tabs } from "../components";
import { dateTime } from "../format";
import useAdminQuery from "../useAdminQuery";
import { displayLabel } from "../../utils/displayLabel";
import { formatPhone, telHref } from "../../utils/telLink";

const STATUSES = [["requested", "Requested"], ["scheduled", "Scheduled"], ["completed", "Completed"], ["cancelled", "Cancelled"]];

/** Members who asked HOMLYO to call them back. */
export default function AdminCallbacks() {
  const [filters, setFilters] = useState({ status: "requested", page: 1 });
  const [selected, setSelected] = useState(null);
  const query = useAdminQuery(() => adminGetCallbacks(filters), JSON.stringify(filters));
  return (
    <>
      <PageHeader title="Callback requests" subtitle="Soonest first. Scheduling one notifies the member."
        actions={<button className="hm-btn hm-btn--ghost" onClick={query.reload}><RefreshCw size={15} /> Refresh</button>} />
      <Tabs active={filters.status} onChange={(status) => setFilters({ status, page: 1 })}
        tabs={[...STATUSES.map(([key, label]) => ({ key, label })), { key: "", label: "All" }]} />
      <Card>
        <ListBody query={query} empty={{ title: "No callback requests here" }}>
          {(rows) => (
            <>
              <AdminTable caption="Callback requests" rows={rows} onRowClick={(r) => setSelected(r)}
                columns={[
                  { key: "user", label: "Member", render: (r) => <strong>{r.user_name || r.user_email}</strong> },
                  { key: "topic", label: "Topic", render: (r) => displayLabel(r.topic_display) },
                  { key: "when", label: "When", render: (r) => `${r.preferred_date} · ${r.slot_display}` },
                  { key: "phone", label: "Phone", hideSm: true, render: (r) => formatPhone(r.phone) },
                  { key: "status", label: "Status", render: (r) => displayLabel(r.status_display) },
                ]} />
              <Pagination page={filters.page} count={query.data?.count || 0} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
            </>
          )}
        </ListBody>
      </Card>
      {selected && <CallbackDrawer cb={selected} onClose={() => setSelected(null)} onDone={() => { setSelected(null); query.reload(); }} />}
    </>
  );
}

function CallbackDrawer({ cb, onClose, onDone }) {
  const [note, setNote] = useState(cb.staff_note || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = async (status) => {
    setBusy(true);
    setError("");
    try {
      await adminUpdateCallback(cb.id, { status, staff_note: note });
      onDone();
    } catch (err) {
      setError(errorMessageFrom(err));
      setBusy(false);
    }
  };
  return (
    <Drawer open title={cb.user_name || cb.user_email} subtitle={`${displayLabel(cb.topic_display)} · ${displayLabel(cb.status_display)}`} onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <KeyValues items={[
        ["Phone", telHref(cb.phone)
          ? <a key="p" href={telHref(cb.phone)}>{formatPhone(cb.phone)}</a>
          : cb.phone || "—"],
        ["E-mail", cb.user_email],
        ["Preferred", `${cb.preferred_date} · ${cb.slot_display}`],
        ["Property", cb.property_title || "—"],
        ["Member’s note", cb.note || "—"],
        ["Requested", dateTime(cb.created_at)],
      ]} />
      <label className="hm-label" htmlFor="cb-note">Note shown to the member (optional)</label>
      <textarea id="cb-note" className="hm-input" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="adm-actions">
        <button type="button" className="hm-btn" disabled={busy} onClick={() => set("scheduled")}>Schedule</button>
        <button type="button" className="hm-btn hm-btn--ghost" disabled={busy} onClick={() => set("completed")}>Completed</button>
        <button type="button" className="hm-btn hm-btn--ghost" disabled={busy} onClick={() => set("cancelled")}>Cancel</button>
      </div>
    </Drawer>
  );
}
