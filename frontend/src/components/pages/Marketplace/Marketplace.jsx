import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Search, SlidersHorizontal } from "lucide-react";

import "../Properties/Properties.css";
import "../../listings/listings.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import CategoryTabs from "../../listings/CategoryTabs";
import ListingResults from "../../listings/ListingResults";

import { getPropertyCategories, getPropertyLocations } from "../../../api/propertyApi";
import { MARKETPLACE_DISCLAIMER, SERVICE_NAMES } from "../../../constants/serviceNames";
import { INDIAN_STATES, UNION_TERRITORIES } from "../../../constants/india";
import { SORT_OPTIONS, filtersToQuery, tabLabel } from "../../../constants/finder";
import useListingSearch from "../../../hooks/useListingSearch";
import useSavedProperties from "../../../hooks/useSavedProperties";

const CATEGORY_HELP = {
  "": "Every listing in the marketplace.",
  buy: "Properties offered for sale.",
  rent: "Homes and spaces on monthly rent.",
  commercial: "Offices, shops, showrooms and warehouses - for sale or rent.",
  plots: "Residential plots and agricultural land.",
  new_projects: "Listings in new or under-construction projects (as declared by the owner).",
  gated: "Properties inside gated communities (as declared by the owner).",
};

/**
 * Dashboard Marketplace - browse every listing by purpose/category with
 * search, location, sorting and pagination. Detailed per-category filters
 * live in the Property Finder; "More filters" carries this selection there.
 */
// The filters this page shows; anything else in the URL is ignored here.
const MARKETPLACE_KEYS = ["category", "q", "state", "city", "ordering", "page"];

function Marketplace({ navigateTo }) {
  const search = useListingSearch({ keys: MARKETPLACE_KEYS });
  const saved = useSavedProperties();
  const { filters, update } = search;
  const [locations, setLocations] = useState(null);
  const [counts, setCounts] = useState(null);

  useEffect(() => {
    getPropertyLocations().then(setLocations).catch(() => setLocations(null));
    getPropertyCategories()
      .then((rows) => setCounts(Object.fromEntries((rows || []).map((c) => [c.key, c.count]))))
      .catch(() => setCounts(null));
  }, []);

  const cities = useMemo(() => {
    if (!locations?.states || !filters.state) return [];
    return locations.states.find((s) => s.name === filters.state)?.cities || [];
  }, [locations, filters.state]);

  const openDetails = useCallback((id) => navigateTo("property-details", id), [navigateTo]);
  const finderQuery = filtersToQuery({ ...filters, page: "" });

  return (
    <AppShell active="marketplace" navigateTo={navigateTo} title="Marketplace">
      <PageHeader
        title={SERVICE_NAMES.MARKETPLACE}
        subtitle="Buy or rent - browse every category of real listings across India."
        actions={
          <button className="hm-btn" onClick={() => navigateTo("add-property")}>
            <Plus size={16} /> Post a property
          </button>
        }
      />

      <Card className="ls-toolbar">
        <CategoryTabs
          value={filters.category}
          onChange={(category) => update({ category })}
          counts={counts}
          label="Listing purpose"
        />
        <div className="ls-toolbar__row">
          <label className="pr-search">
            <Search size={16} aria-hidden="true" />
            <span className="hm-visually-hidden">Search the marketplace</span>
            <input
              type="search"
              value={filters.q}
              onChange={(e) => update({ q: e.target.value.slice(0, 100) })}
              placeholder="Search title, city, locality or project…"
            />
          </label>
          <label className="hm-visually-hidden" htmlFor="mk-state">State / UT</label>
          <select
            id="mk-state"
            className="hm-input pr-sort"
            value={filters.state}
            onChange={(e) => update({ state: e.target.value, city: "" })}
          >
            <option value="">All of India</option>
            <optgroup label="States">
              {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </optgroup>
            <optgroup label="Union territories">
              {UNION_TERRITORIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </optgroup>
          </select>
          {filters.state && (
            <>
              <label className="hm-visually-hidden" htmlFor="mk-city">City</label>
              <select
                id="mk-city"
                className="hm-input pr-sort"
                value={filters.city}
                onChange={(e) => update({ city: e.target.value })}
                disabled={!cities.length}
              >
                <option value="">{cities.length ? "Any city" : "No cities yet"}</option>
                {cities.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
              </select>
            </>
          )}
          <label className="hm-visually-hidden" htmlFor="mk-sort">Sort listings</label>
          <select
            id="mk-sort"
            className="hm-input pr-sort"
            value={filters.ordering}
            onChange={(e) => update({ ordering: e.target.value })}
          >
            {SORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
          <button
            type="button"
            className="hm-btn hm-btn--ghost"
            onClick={() => navigateTo(`properties${finderQuery ? `?${finderQuery}` : ""}`)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" /> More filters
          </button>
        </div>
      </Card>

      <section id="listing-results" aria-labelledby="mk-results-title" style={{ scrollMarginTop: 80 }}>
        <div className="ls-heading">
          <h2 id="mk-results-title">{tabLabel(filters.category)}</h2>
          <p>{CATEGORY_HELP[filters.category || ""]}</p>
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
          hasFilters={Boolean(filters.q || filters.state || filters.city)}
          onClearFilters={() => update({ q: "", state: "", city: "" })}
          emptyTitle={`No ${filters.category ? tabLabel(filters.category) : ""} listings yet`.replace("  ", " ")}
          emptyMessage="New listings appear here as soon as owners post them."
          emptyAction={
            <button className="hm-btn" onClick={() => navigateTo("add-property")}>
              <Plus size={16} /> List a property
            </button>
          }
        />
      </section>
      <p className="pr-meta" style={{ marginTop: 16, textTransform: "none" }}>{MARKETPLACE_DISCLAIMER}</p>
    </AppShell>
  );
}

export default Marketplace;
