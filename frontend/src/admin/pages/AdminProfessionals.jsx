import { useState } from "react";
import { RefreshCw } from "lucide-react";

import Card, { PageHeader } from "../../components/ui/Card";
import { fetchAuthedBlobUrl } from "../../api/api";
import { adminGetProfessionals, adminReviewProfessional, professionalDocumentUrl } from "../../api/platformApi";
import { errorMessageFrom } from "../../utils/apiErrors";
import { AdminTable, Alert, Drawer, KeyValues, ListBody, Pagination, Tabs } from "../components";
import { dateTime } from "../format";
import useAdminQuery from "../useAdminQuery";
import { displayLabel } from "../../utils/displayLabel";

const STATUSES = [
  ["pending", "Under review"], ["changes_requested", "Changes requested"], ["verified", "Verified"], ["rejected", "Not approved"],
];

/** Agent / builder applications: check documents, then verify, ask for changes or reject. */
export default function AdminProfessionals() {
  const [filters, setFilters] = useState({ status: "pending", page: 1 });
  const [selected, setSelected] = useState(null);
  const query = useAdminQuery(() => adminGetProfessionals(filters), JSON.stringify(filters));
  return (
    <>
      <PageHeader title="Agent & builder verification"
        subtitle="Check each applicant’s RERA registration (on the state RERA portal) and company documents before verifying."
        actions={<button className="hm-btn hm-btn--ghost" onClick={query.reload}><RefreshCw size={15} /> Refresh</button>} />
      <Tabs active={filters.status} onChange={(status) => setFilters({ status, page: 1 })}
        tabs={[...STATUSES.map(([key, label]) => ({ key, label })), { key: "", label: "All" }]} />
      <Card>
        <ListBody query={query} empty={{ title: "No applications here" }}>
          {(rows) => (
            <>
              <AdminTable caption="Professional applications" rows={rows} onRowClick={(r) => setSelected(r)}
                columns={[
                  { key: "display_name", label: "Name", render: (r) => <strong>{r.display_name}</strong> },
                  { key: "kind", label: "Type", render: (r) => displayLabel(r.kind_display) },
                  { key: "rera", label: "RERA no.", hideSm: true, render: (r) => r.rera_number || "—" },
                  { key: "city", label: "City", hideSm: true, render: (r) => r.city },
                  { key: "docs", label: "Docs", render: (r) => (r.documents || []).length },
                  { key: "status", label: "Status", render: (r) => displayLabel(r.status_display) },
                  { key: "submitted_at", label: "Submitted", hideSm: true, render: (r) => dateTime(r.submitted_at) },
                ]} />
              <Pagination page={filters.page} count={query.data?.count || 0} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
            </>
          )}
        </ListBody>
      </Card>
      {selected && <ReviewDrawer pro={selected} onClose={() => setSelected(null)} onDone={() => { setSelected(null); query.reload(); }} />}
    </>
  );
}

function ReviewDrawer({ pro, onClose, onDone }) {
  const [note, setNote] = useState(pro.review_note || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const act = async (action) => {
    setBusy(true);
    setError("");
    try {
      await adminReviewProfessional(pro.id, { action, note });
      onDone();
    } catch (err) {
      setError(errorMessageFrom(err));
      setBusy(false);
    }
  };
  const view = async (d) => {
    try {
      const url = await fetchAuthedBlobUrl(professionalDocumentUrl(d.id));
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setError(errorMessageFrom(err));
    }
  };
  return (
    <Drawer open title={pro.display_name} subtitle={`${displayLabel(pro.kind_display)} · ${displayLabel(pro.status_display)}`} onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <KeyValues items={[
        ["Account", `${pro.user_name || "—"} (${pro.user_email})`],
        ["Company", pro.company_name || "—"],
        ["RERA number", pro.rera_number || "—"],
        ["City / state", [pro.city, pro.state].filter(Boolean).join(", ")],
        ["Experience", pro.years_experience ?? "—"],
        ["Website", pro.website || "—"],
        ["About", pro.about || "—"],
        ["Submitted", dateTime(pro.submitted_at)],
      ]} />
      <h3 className="adm-h3">Documents</h3>
      {(pro.documents || []).length === 0 ? <p>No documents uploaded.</p> : (
        <ul className="adm-doclist">
          {pro.documents.map((d) => (
            <li key={d.id}>
              {displayLabel(d.doc_type_display)}{d.original_name ? ` · ${d.original_name}` : ""}{" "}
              <button type="button" className="hm-btn hm-btn--ghost" onClick={() => view(d)}>Open</button>
            </li>
          ))}
        </ul>
      )}
      <label className="hm-label" htmlFor="pro-note">Note to the applicant (required to request changes or reject)</label>
      <textarea id="pro-note" className="hm-input" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="adm-actions">
        <button type="button" className="hm-btn" disabled={busy || !(pro.documents || []).length} onClick={() => act("verify")}>Verify</button>
        <button type="button" className="hm-btn hm-btn--ghost" disabled={busy || !note.trim()} onClick={() => act("request_changes")}>Request changes</button>
        <button type="button" className="hm-btn hm-btn--ghost" disabled={busy || !note.trim()} onClick={() => act("reject")}>Reject</button>
      </div>
    </Drawer>
  );
}
