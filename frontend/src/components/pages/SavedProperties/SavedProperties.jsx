import { useCallback, useEffect, useRef, useState } from "react";
import { Bookmark, Building2, RefreshCw, Trash2 } from "lucide-react";

import "./SavedProperties.css";
import "../../listings/listings.css";

import AppShell from "../../ui/AppShell";
import { PageHeader } from "../../ui/Card";
import PropertyCard from "../../ui/PropertyCard";
import Pagination from "../../listings/Pagination";
import { CardSkeletonGrid, EmptyState, ErrorState } from "../../ui/States";

import { apiDelete, apiGet } from "../../../api/api";
import { asList } from "../../../utils/format";

const SAVED = "/api/dashboard/saved-properties/";
const PAGE_SIZE = 12;

/**
 * SAVED PROPERTIES - GET /api/dashboard/saved-properties/ (scoped to the
 * user on the server), newest first, paginated. Each row embeds the public
 * listing card fields; removing calls DELETE on the saved-row id.
 */
function SavedProperties({ navigateTo }) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ status: "loading", items: [], count: 0, error: "" });
  const [removing, setRemoving] = useState(null);
  const [notice, setNotice] = useState(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setState((s) => ({ ...s, status: "loading", error: "" }));
    try {
      const data = await apiGet(`${SAVED}?page_size=${PAGE_SIZE}${page > 1 ? `&page=${page}` : ""}`);
      if (mine !== seq.current) return;
      const rows = asList(data);
      setState({ status: "ready", items: rows, count: data?.count ?? rows.length, error: "" });
    } catch (err) {
      if (mine !== seq.current) return;
      if (err?.status === 404 && page > 1) {
        setPage(1);
        return;
      }
      setState({ status: "error", items: [], count: 0, error: err?.message || "Unable to load saved properties." });
    }
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (row) => {
    setRemoving(row.id);
    setNotice(null);
    const previous = state;
    setState((s) => ({ ...s, items: s.items.filter((x) => x.id !== row.id), count: Math.max(0, s.count - 1) }));
    try {
      await apiDelete(`${SAVED}${row.id}/`);
      setNotice({ kind: "success", text: "Removed from your saved properties." });
      if (previous.items.length === 1 && page > 1) setPage(page - 1);
    } catch {
      setState(previous);
      setNotice({ kind: "error", text: "Couldn't remove that property. Please try again." });
    } finally {
      setRemoving(null);
    }
  };

  const pageCount = Math.max(1, Math.ceil(state.count / PAGE_SIZE));

  return (
    <AppShell active="saved-properties" navigateTo={navigateTo} title="Saved properties">
      <PageHeader
        title="Saved properties"
        subtitle={state.status === "ready" ? `${state.count} saved` : "Your shortlist"}
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      {notice && (
        <div className={`hm-alert hm-alert--${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}
          style={{ marginBottom: 16 }}>
          {notice.text}
        </div>
      )}

      {state.status === "loading" && state.items.length === 0 ? (
        <CardSkeletonGrid count={4} />
      ) : state.status === "error" ? (
        <ErrorState message={state.error} onRetry={load} />
      ) : state.items.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title="No saved properties"
          message="Tap the bookmark on any listing to shortlist it here."
          action={
            <button className="hm-btn" onClick={() => navigateTo("marketplace")}>
              Browse the marketplace
            </button>
          }
        />
      ) : (
        <>
          <div className="ap-propgrid">
            {state.items.map((row) =>
              row.property ? (
                <div key={row.id} className="sv-item">
                  <PropertyCard
                    property={row.property}
                    onOpen={(id) => navigateTo("property-details", id)}
                    onToggleSave={() => remove(row)}
                    saved
                    saveBusy={removing === row.id}
                  />
                </div>
              ) : (
                <article key={row.id} className="ap-prop sv-gone">
                  <div className="ap-prop__ph"><Building2 size={28} aria-hidden="true" /></div>
                  <div className="ap-prop__body">
                    <h3>Listing no longer available</h3>
                    <span className="ap-prop__loc">The owner removed this listing.</span>
                  </div>
                  <div className="ap-prop__foot">
                    <button className="hm-btn hm-btn--ghost hm-btn--block" onClick={() => remove(row)}
                      disabled={removing === row.id}>
                      <Trash2 size={15} aria-hidden="true" /> Remove
                    </button>
                  </div>
                </article>
              )
            )}
          </div>
          <Pagination page={page} pageCount={pageCount} onChange={setPage} />
        </>
      )}
    </AppShell>
  );
}

export default SavedProperties;
