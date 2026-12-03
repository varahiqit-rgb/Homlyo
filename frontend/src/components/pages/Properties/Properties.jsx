import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Building2, Plus, Search, Bookmark, SlidersHorizontal, X } from "lucide-react";

import "./Properties.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import PropertyCard from "../../ui/PropertyCard";
import { CardSkeletonGrid, EmptyState, ErrorState } from "../../ui/States";

import { getProperties, getPropertyLocations } from "../../../api/propertyApi";
import { apiGet, apiPost, apiDelete, toApiPath } from "../../../api/api";
import { SERVICE_NAMES, MARKETPLACE_DISCLAIMER } from "../../../constants/serviceNames";
import { INDIAN_STATES, SORT_OPTIONS, UNION_TERRITORIES } from "../../../constants/india";
import { asList } from "../../../utils/format";
import { clearPendingSearch, peekPendingSearch } from "../../../utils/propertySearch";

const SAVED = "/api/dashboard/saved-properties/";

const PURPOSES = [
  { key: "", label: "All" },
  { key: "sale", label: "For Sale" },
  { key: "rent", label: "For Rent" },
  { key: "use", label: "In Use" },
];

const EMPTY_FILTERS = { state: "", city: "", locality: "", pincode: "", ordering: "" };

/**
 * PROPERTIES MODULE — listing & discovery (properties in India; buyers from
 * anywhere).
 *
 * Every filter is a query parameter so the server does the filtering and
 * its visibility rules are never bypassed: purpose, free text, Indian
 * state / UT, city, locality, PIN code (full or 3-5 digit prefix) and sort.
 */
function Properties({ navigateTo }) {
  const [tab, setTab] = useState("browse"); // browse | mine | saved
  const [purpose, setPurpose] = useState("");
  // A search started from the Home Page hero (possibly before sign-in)
  // arrives as the initial free-text query. Read here, cleared in an effect
  // below: StrictMode runs state initializers twice, so the initializer
  // itself must not consume it.
  const [q, setQ] = useState(peekPendingSearch);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [locations, setLocations] = useState(null);

  const [items, setItems] = useState([]);
  const [savedRows, setSavedRows] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [saveBusy, setSaveBusy] = useState(null);
  const [total, setTotal] = useState(0);
  const [nextPage, setNextPage] = useState(null);
  const [moreBusy, setMoreBusy] = useState(false);

  // saved property_id -> saved-row id, so the bookmark toggle can DELETE.
  const savedIndex = useMemo(() => {
    const m = new Map();
    savedRows.forEach((r) => m.set(r.property_id ?? r.property?.id, r.id));
    return m;
  }, [savedRows]);
  const savedIndexRef = useRef(savedIndex);
  useEffect(() => {
    savedIndexRef.current = savedIndex;
  }, [savedIndex]);

  const debounce = useRef();
  const requestSeq = useRef(0);

  // Saved bookmarks: loaded once (and when the Saved tab is opened), not on
  // every filter keystroke as before.
  const loadSaved = useCallback(async () => {
    const rows = await apiGet(SAVED).then(asList).catch(() => []);
    setSavedRows(rows);
    return rows;
  }, []);

  useEffect(() => {
    clearPendingSearch();
  }, []);

  useEffect(() => {
    loadSaved();
    getPropertyLocations().then(setLocations).catch(() => setLocations(null));
  }, [loadSaved]);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setStatus("loading");
    setError("");
    try {
      if (tab === "saved") {
        const rows = await loadSaved();
        if (seq !== requestSeq.current) return;
        setItems(rows.map((r) => ({ ...(r.property || {}), id: r.property_id ?? r.property?.id })));
        setTotal(rows.length);
        setNextPage(null);
        setStatus("ready");
        return;
      }

      const params = new URLSearchParams();
      if (tab === "mine") params.set("mine", "1");
      if (purpose) params.set("purpose", purpose);
      if (q.trim()) params.set("q", q.trim());
      for (const [key, value] of Object.entries(filters)) {
        if (value && value.trim()) params.set(key, value.trim());
      }

      const data = await getProperties(params.toString());
      if (seq !== requestSeq.current) return; // a newer search superseded this one
      const rows = asList(data);
      setItems(rows);
      setTotal(typeof data?.count === "number" ? data.count : rows.length);
      setNextPage(toApiPath(data?.next));
      setStatus("ready");
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err?.message || "Unable to load properties.");
      setStatus("error");
    }
  }, [tab, purpose, q, filters, loadSaved]);

  // Debounce typed inputs; run chip/select changes immediately.
  const typing = Boolean(q || filters.locality || filters.pincode);
  useEffect(() => {
    clearTimeout(debounce.current);
    debounce.current = setTimeout(load, typing ? 350 : 0);
    return () => clearTimeout(debounce.current);
  }, [load, typing]);

  const openDetails = useCallback((id) => navigateTo("property-details", id), [navigateTo]);

  const loadMore = async () => {
    if (!nextPage) return;
    setMoreBusy(true);
    try {
      const data = await apiGet(nextPage);
      setItems((prev) => [...prev, ...asList(data)]);
      setNextPage(toApiPath(data?.next));
    } catch (err) {
      setError(err?.message || "Unable to load more properties.");
    } finally {
      setMoreBusy(false);
    }
  };

  // Stable identity so memoised cards don't all re-render on each change.
  const toggleSave = useCallback(
    async (p) => {
      const rowId = savedIndexRef.current.get(p.id);
      setSaveBusy(p.id);
      try {
        if (rowId) {
          setSavedRows((prev) => prev.filter((r) => r.id !== rowId));
          await apiDelete(`${SAVED}${rowId}/`);
        } else {
          const created = await apiPost(SAVED, { property_id: p.id });
          setSavedRows((prev) => [{ ...created, property_id: p.id }, ...prev]);
        }
      } catch (err) {
        setError(err?.message || "Couldn't update saved properties.");
        loadSaved();
      } finally {
        setSaveBusy(null);
      }
    },
    [loadSaved]
  );

  const setFilter = (key) => (e) => {
    const value = e.target.value;
    setFilters((f) => ({ ...f, [key]: value, ...(key === "state" ? { city: "" } : {}) }));
  };

  const activeFilterCount = Object.entries(filters).filter(([k, v]) => k !== "ordering" && v).length;

  const citiesForState = useMemo(() => {
    if (!locations?.states) return [];
    if (filters.state) return locations.states.find((s) => s.name === filters.state)?.cities || [];
    return locations.states.flatMap((s) => s.cities || []);
  }, [locations, filters.state]);

  const stateCount = (name) => locations?.states?.find((s) => s.name === name)?.count;

  const pinInvalid = filters.pincode && !/^\d{3,6}$/.test(filters.pincode.trim());

  const emptyCopy =
    tab === "mine"
      ? { title: "You haven't listed a property yet", msg: "Post a property and it's live in the Marketplace immediately." }
      : tab === "saved"
      ? { title: "No saved properties", msg: "Bookmark properties while browsing to compare them later." }
      : { title: "No properties match", msg: "Try another state, city, PIN code or search term." };

  const stateOption = (name) => {
    const n = stateCount(name);
    return (
      <option key={name} value={name}>
        {name}
        {n ? ` (${n})` : ""}
      </option>
    );
  };

  return (
    <AppShell active="properties" navigateTo={navigateTo} title={SERVICE_NAMES.MARKETPLACE}>
      <PageHeader
        title={SERVICE_NAMES.MARKETPLACE}
        subtitle="Discover properties across India - from wherever you are."
        actions={
          <button className="hm-btn" onClick={() => navigateTo("add-property")}>
            <Plus size={16} /> Post a property
          </button>
        }
      />

      <div className="hm-alert hm-alert--info" style={{ marginBottom: 16 }}>
        {MARKETPLACE_DISCLAIMER} All listings are located in India and priced in Indian Rupees (INR).
      </div>

      <Card className="pr-toolbar">
        <div className="pr-tabs" role="tablist">
          {[
            ["browse", "Browse"],
            ["mine", "My properties"],
            ["saved", "Saved"],
          ].map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? "is-active" : ""}
              onClick={() => setTab(key)}
            >
              {key === "saved" && <Bookmark size={14} style={{ verticalAlign: "-2px" }} />}{" "}
              {label}
            </button>
          ))}
        </div>

        {tab !== "saved" && (
          <div className="pr-filters">
            <div className="pr-chips" role="group" aria-label="Filter by purpose">
              {PURPOSES.map((opt) => (
                <button
                  key={opt.key}
                  className={`pr-chip${purpose === opt.key ? " is-active" : ""}`}
                  aria-pressed={purpose === opt.key}
                  onClick={() => setPurpose(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <label className="pr-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search title, area or description…"
                aria-label="Search properties"
              />
            </label>
            <button
              type="button"
              className={`pr-chip${showFilters || activeFilterCount ? " is-active" : ""}`}
              aria-expanded={showFilters}
              aria-controls="pr-location-filters"
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersHorizontal size={14} style={{ verticalAlign: "-2px" }} /> Location
              {activeFilterCount ? ` (${activeFilterCount})` : ""}
            </button>
            <select
              className="hm-input pr-sort"
              aria-label="Sort properties"
              value={filters.ordering}
              onChange={setFilter("ordering")}
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {tab !== "saved" && showFilters && (
          <div id="pr-location-filters" className="pr-geo" role="group" aria-label="Location filters">
            <div className="hm-field">
              <label className="hm-label" htmlFor="pr-state">State / UT</label>
              <select id="pr-state" className="hm-input" value={filters.state} onChange={setFilter("state")}>
                <option value="">All of India</option>
                <optgroup label="States">{INDIAN_STATES.map(stateOption)}</optgroup>
                <optgroup label="Union territories">{UNION_TERRITORIES.map(stateOption)}</optgroup>
              </select>
            </div>
            <div className="hm-field">
              <label className="hm-label" htmlFor="pr-city">City</label>
              <select
                id="pr-city"
                className="hm-input"
                value={filters.city}
                onChange={setFilter("city")}
                disabled={!citiesForState.length}
              >
                <option value="">{citiesForState.length ? "Any city" : "No cities yet"}</option>
                {citiesForState.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.count})
                  </option>
                ))}
              </select>
            </div>
            <div className="hm-field">
              <label className="hm-label" htmlFor="pr-locality">Locality / area</label>
              <input
                id="pr-locality"
                className="hm-input"
                value={filters.locality}
                onChange={setFilter("locality")}
                placeholder="e.g. Indiranagar"
              />
            </div>
            <div className="hm-field">
              <label className="hm-label" htmlFor="pr-pin">PIN code</label>
              <input
                id="pr-pin"
                className="hm-input"
                inputMode="numeric"
                maxLength={6}
                value={filters.pincode}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }))
                }
                placeholder="560038 or 560"
                aria-invalid={Boolean(pinInvalid)}
                aria-describedby="pr-pin-help"
              />
              <span id="pr-pin-help" className="pr-meta">
                Full 6-digit PIN, or the first 3 digits for a region.
              </span>
            </div>
            {activeFilterCount > 0 && (
              <button
                type="button"
                className="hm-btn hm-btn--ghost pr-clear"
                onClick={() => setFilters((f) => ({ ...EMPTY_FILTERS, ordering: f.ordering }))}
              >
                <X size={14} /> Clear location
              </button>
            )}
          </div>
        )}
      </Card>

      <div style={{ marginTop: 20 }}>
        {status === "loading" ? (
          <CardSkeletonGrid count={6} />
        ) : status === "error" ? (
          <ErrorState message={error} onRetry={load} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={tab === "saved" ? Bookmark : Building2}
            title={emptyCopy.title}
            message={emptyCopy.msg}
            action={
              tab !== "saved" && (
                <button className="hm-btn" onClick={() => navigateTo("add-property")}>
                  <Plus size={16} /> Add a property
                </button>
              )
            }
          />
        ) : (
          <>
            <p className="pr-count" aria-live="polite">
              {total} {total === 1 ? "property" : "properties"}
              {items.length < total ? ` · showing ${items.length}` : ""}
            </p>
            <div className="ap-propgrid">
              {items.map((p, i) => (
                <PropertyCard
                  key={p.id}
                  property={p}
                  onOpen={openDetails}
                  onToggleSave={toggleSave}
                  saved={savedIndex.has(p.id)}
                  saveBusy={saveBusy === p.id}
                  showOwnerTag
                  isOwner={p.is_owner}
                  priority={i < 2}
                />
              ))}
            </div>
            {nextPage && (
              <div style={{ display: "flex", justifyContent: "center", marginTop: 20 }}>
                <button className="hm-btn hm-btn--ghost" onClick={loadMore} disabled={moreBusy}>
                  {moreBusy ? <><span className="hm-spinner" /> Loading…</> : "Load more"}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

export default Properties;
