import { useState } from "react";
import { RefreshCw } from "lucide-react";

import Card, { PageHeader } from "../../components/ui/Card";
import { adminGetListingReports, adminListingAction, adminUpdateListingReport } from "../../api/platformApi";
import { errorMessageFrom } from "../../utils/apiErrors";
import { AdminTable, Alert, Drawer, KeyValues, ListBody, Pagination, Tabs } from "../components";
import { dateTime } from "../format";
import useAdminQuery from "../useAdminQuery";
import { displayLabel } from "../../utils/displayLabel";

const STATUSES = [["open", "Open"], ["reviewing", "Under review"], ["resolved", "Resolved"], ["dismissed", "Dismissed"]];

/** Reports of suspicious listings from signed-in members. */
export default function AdminListingReports({ navigateTo }) {
  const [filters, setFilters] = useState({ status: "open", page: 1 });
  const [selected, setSelected] = useState(null);
  const query = useAdminQuery(() => adminGetListingReports(filters), JSON.stringify(filters));
  return (
    <>
      <PageHeader title="Listing reports"
        subtitle="Members’ reports of suspicious or wrong listings. Reporters are never shown to listers."
        actions={<button className="hm-btn hm-btn--ghost" onClick={query.reload}><RefreshCw size={15} /> Refresh</button>} />
      <Tabs active={filters.status} onChange={(status) => setFilters({ status, page: 1 })}
        tabs={[...STATUSES.map(([key, label]) => ({ key, label })), { key: "", label: "All" }]} />
      <Card>
        <ListBody query={query} empty={{ title: "No reports here" }}>
          {(rows) => (
            <>
              <AdminTable caption="Listing reports" rows={rows} onRowClick={(r) => setSelected(r)}
                columns={[
                  { key: "property_title", label: "Listing", render: (r) => <strong>{r.property_title}</strong> },
                  { key: "reason", label: "Reason", render: (r) => displayLabel(r.reason_display) },
                  { key: "count", label: "Open on listing", hideSm: true, render: (r) => r.open_reports_on_listing },
                  { key: "status", label: "Status", render: (r) => (r.listing_on_hold ? `${displayLabel(r.status_display)} · listing on hold` : displayLabel(r.status_display)) },
                  { key: "created_at", label: "Reported", hideSm: true, render: (r) => dateTime(r.created_at) },
                ]} />
              <Pagination page={filters.page} count={query.data?.count || 0} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
            </>
          )}
        </ListBody>
      </Card>
      {selected && (
        <ReportDrawer report={selected} navigateTo={navigateTo} onClose={() => setSelected(null)}
          onDone={() => { setSelected(null); query.reload(); }} />
      )}
    </>
  );
}

function ReportDrawer({ report: initial, onClose, onDone, navigateTo }) {
  const [report, setReport] = useState(initial);
  const [note, setNote] = useState(initial.resolution_note || "");
  const [ownerMsg, setOwnerMsg] = useState(initial.listing_hold_note || "");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = async (status) => {
    setBusy(true);
    setError("");
    try {
      await adminUpdateListingReport(report.id, { status, resolution_note: note });
      onDone();
    } catch (err) {
      setError(errorMessageFrom(err));
      setBusy(false);
    }
  };
  const listingAction = async (action) => {
    setBusy(true);
    setError("");
    setDone("");
    try {
      const r = await adminListingAction(report.id, { action, message: ownerMsg });
      setReport(r);
      setDone({ hold: "Listing is on hold and the owner was told why.", ask_owner: "The owner was asked to fix the listing.",
        release: "Listing is visible again; the owner was told." }[action]);
    } catch (err) {
      setError(errorMessageFrom(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer open title={report.property_title} subtitle={`${displayLabel(report.reason_display)} · ${displayLabel(report.status_display)}`} onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      {done && <Alert tone="success">{done}</Alert>}
      <KeyValues items={[
        ["Details", report.details || "—"],
        ["Reported by", report.reporter_email],
        ["Listing owner", report.property_owner_email || "—"],
        ["Open reports on this listing", report.open_reports_on_listing],
        ["Reported", dateTime(report.created_at)],
        ["Handled", report.handled_at ? dateTime(report.handled_at) : "—"],
      ]} />
      {report.property_id && (
        <p>
          <button type="button" className="hm-btn hm-btn--ghost" onClick={() => navigateTo?.("admin/properties")}>Open Properties to act on the listing</button>{" "}
          <a className="hm-btn hm-btn--ghost" href={`/property/${report.property_id}`} target="_blank" rel="noopener noreferrer">View public page</a>
        </p>
      )}
      {report.property_id && (
        <div className="adm-modbox">
          <h3 className="adm-h3">Act on the listing {report.listing_on_hold && <span className="adm-hold">On hold</span>}</h3>
          <p className="adm-muted">The owner gets an in-app notification with your message. They are never told who reported it.</p>
          <label className="hm-label" htmlFor="rep-owner">Message to the owner</label>
          <textarea id="rep-owner" className="hm-input" rows={2} maxLength={500} value={ownerMsg}
            onChange={(e) => setOwnerMsg(e.target.value)} placeholder="e.g. The photos don’t match the address. Please upload photos of this property." />
          <div className="adm-actions">
            {!report.listing_on_hold && (
              <button type="button" className="hm-btn" disabled={busy || !ownerMsg.trim()} onClick={() => listingAction("hold")}>Hold listing</button>
            )}
            <button type="button" className="hm-btn hm-btn--ghost" disabled={busy || !ownerMsg.trim()} onClick={() => listingAction("ask_owner")}>Ask owner to fix</button>
            {report.listing_on_hold && (
              <button type="button" className="hm-btn hm-btn--ghost" disabled={busy} onClick={() => listingAction("release")}>Release hold</button>
            )}
          </div>
        </div>
      )}
      <label className="hm-label" htmlFor="rep-note">Resolution note (required to resolve or dismiss; the reporter is told the outcome)</label>
      <textarea id="rep-note" className="hm-input" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="adm-actions">
        {report.status === "open" && <button type="button" className="hm-btn hm-btn--ghost" disabled={busy} onClick={() => set("reviewing")}>Mark under review</button>}
        <button type="button" className="hm-btn" disabled={busy || !note.trim()} onClick={() => set("resolved")}>Resolved: action taken</button>
        <button type="button" className="hm-btn hm-btn--ghost" disabled={busy || !note.trim()} onClick={() => set("dismissed")}>Dismiss</button>
      </div>
      {done && <button type="button" className="hm-btn hm-btn--ghost" onClick={onDone}>Close and refresh</button>}
    </Drawer>
  );
}
