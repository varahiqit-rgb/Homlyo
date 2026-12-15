import { useCallback, useEffect, useState } from "react";
import { Plus, Search, SlidersHorizontal } from "lucide-react";

import "./Properties.css";
import "../../listings/listings.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import CategoryTabs from "../../listings/CategoryTabs";
import FinderFilters from "../../listings/FinderFilters";
import ListingResults from "../../listings/ListingResults";

import { getPropertyCategories, getPropertyLocations } from "../../../api/propertyApi";
import { MARKETPLACE_DISCLAIMER, PROPERTY_SEARCH } from "../../../constants/serviceNames";
import { SORT_OPTIONS, activeFilterCount, tabLabel } from "../../../constants/finder";
import useListingSearch from "../../../hooks/useListingSearch";
import useSavedProperties from "../../../hooks/useSavedProperties";

/**
 * PROPERTY FINDER - search the marketplace by category with the filters
 * that matter for it (constants/finder.js). Every filter is a server-side
 * query parameter and is mirrored in the page URL, so a category chosen on
 * the homepage, a refresh or a shared link all open the same results.
 */
function Properties({ navigateTo }) {
  const search = useListingSearch();
  const saved = useSavedProperties();
  const { filters, update, clearFilters } = search;
  const [locations, setLocations] = useState(null);
  const [counts, setCounts] = useState(null);
  const filterCount = activeFilterCount(filters);
  const [showFilters, setShowFilters] = useState(filterCount > 0);

  useEffect(() => {
    getPropertyLocations().then(setLocations).catch(() => setLocations(null));
    getPropertyCategories()
      .then((rows) => setCounts(Object.fromEntries((rows || []).map((c) => [c.key, c.count]))))
      .catch(() => setCounts(null));
  }, []);

  const openDetails = useCallback((id) => navigateTo("property-details", id), [navigateTo]);

  return (
    <AppShell active="properties" navigateTo={navigateTo} title={PROPERTY_SEARCH}>
      <PageHeader
        title={PROPERTY_SEARCH}
        subtitle="Search owner-listed properties across India by category, location, budget and more."
        actions={
          <button className="hm-btn" onClick={() => navigateTo("add-property")}>
            <Plus size={16} /> Post a property
          </button>
        }
      />

      <Card className="ls-toolbar">
        <CategoryTabs value={filters.category} onChange={(category) => update({ category })} counts={counts} />

        <div className="ls-toolbar__row">
          <label className="pr-search">
            <Search size={16} aria-hidden="true" />
            <span className="hm-visually-hidden">Search properties</span>
            <input
              type="search"
              value={filters.q}
              onChange={(e) => update({ q: e.target.value.slice(0, 100) })}
              placeholder="Search by title, city, locality or project…"
            />
          </label>
          <button
            type="button"
            className={`pr-chip${showFilters || filterCount ? " is-active" : ""}`}
            aria-expanded={showFilters}
            aria-controls="finder-filters"
            onClick={() => setShowFilters((v) => !v)}
          >
            <SlidersHorizontal size={14} style={{ verticalAlign: "-2px" }} aria-hidden="true" /> Filters
            {filterCount ? ` (${filterCount})` : ""}
          </button>
          <label className="hm-visually-hidden" htmlFor="finder-sort">Sort properties</label>
          <select
            id="finder-sort"
            className="hm-input pr-sort"
            value={filters.ordering}
            onChange={(e) => update({ ordering: e.target.value })}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </select>
        </div>

        {showFilters && (
          <div id="finder-filters">
            <FinderFilters filters={filters} update={update} onClear={clearFilters} locations={locations} />
          </div>
        )}
      </Card>

      <p className="pr-meta" style={{ margin: "12px 2px 0", textTransform: "none" }}>
        {MARKETPLACE_DISCLAIMER} Listings are in India and priced in Indian Rupees (INR).
      </p>

      <section id="listing-results" aria-labelledby="finder-results-title" style={{ scrollMarginTop: 80 }}>
        <div className="ls-heading">
          <h2 id="finder-results-title">{tabLabel(filters.category)}</h2>
        </div>
        {saved.error && (
          <div className="hm-alert hm-alert--error" role="alert" style={{ marginBottom: 12 }}>
            {saved.error}
          </div>
        )}
        <ListingResults
          search={search}
          saved={saved}
          onOpen={openDetails}
          hasFilters={filterCount > 0 || Boolean(filters.q)}
          onClearFilters={() => {
            clearFilters();
            update({ q: "" });
          }}
          emptyTitle={filters.category ? `No ${tabLabel(filters.category)} listings match` : "No properties match"}
          emptyMessage={
            filterCount || filters.q
              ? "Try widening your budget or area, or clearing some filters."
              : "No listings in this category yet. New listings appear here as soon as they're posted."
          }
          emptyAction={
            <button className="hm-btn" onClick={() => navigateTo("add-property")}>
              <Plus size={16} /> List a property
            </button>
          }
        />
      </section>
    </AppShell>
  );
}

export default Properties;
