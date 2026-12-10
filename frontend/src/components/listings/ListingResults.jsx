import { Building2, SearchX } from "lucide-react";

import PropertyCard from "../ui/PropertyCard";
import { CardSkeletonGrid, EmptyState, ErrorState } from "../ui/States";
import Pagination from "./Pagination";

/**
 * Results area shared by the Property Finder and the dashboard
 * Marketplace: count line, card grid, pagination and the loading / empty /
 * error states. Only real API rows are ever rendered.
 */
export default function ListingResults({
  search,
  saved,
  onOpen,
  emptyTitle = "No properties match",
  emptyMessage = "Try another category, location or budget.",
  emptyAction = null,
  hasFilters = false,
  onClearFilters,
  resultsId = "listing-results",
  compare = null,
}) {
  const { status, items, count, page, pageCount, pageSize, error, reload, setPage } = search;
  const loading = status === "loading";

  const goTo = (n) => {
    setPage(n);
    document.getElementById(resultsId)?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  };

  if (loading && items.length === 0) return <CardSkeletonGrid count={6} />;
  if (status === "error") return <ErrorState message={error} onRetry={reload} />;
  if (status === "ready" && items.length === 0) {
    return (
      <EmptyState
        icon={hasFilters ? SearchX : Building2}
        title={emptyTitle}
        message={emptyMessage}
        action={
          hasFilters && onClearFilters ? (
            <button type="button" className="hm-btn hm-btn--ghost" onClick={onClearFilters}>
              Clear filters
            </button>
          ) : (
            emptyAction
          )
        }
      />
    );
  }

  const first = (page - 1) * pageSize + 1;
  const last = Math.min(first + items.length - 1, count);

  return (
    <div className={`ls-results${loading ? " is-refreshing" : ""}`} aria-busy={loading}>
      <p className="pr-count" aria-live="polite">
        {count} {count === 1 ? "property" : "properties"}
        {count > items.length ? ` · showing ${first}–${last}` : ""}
      </p>
      <div className="ap-propgrid">
        {items.map((p, i) => (
          <PropertyCard
            key={p.id}
            property={p}
            onOpen={onOpen}
            onToggleSave={p.is_owner ? undefined : saved?.toggle}
            saved={saved?.isSaved(p.id)}
            saveBusy={saved?.busyId === p.id}
            showOwnerTag
            isOwner={p.is_owner}
            priority={i < 2}
            onToggleCompare={compare?.toggle}
            compared={compare?.isOn?.(p.id)}
          />
        ))}
      </div>
      <Pagination page={page} pageCount={pageCount} onChange={goTo} />
    </div>
  );
}
