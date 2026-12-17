import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BellRing, LayoutGrid, Map as MapIcon, Search, SlidersHorizontal, X } from "lucide-react";

import { useAuth } from "../../auth/AuthContext";
import { getPropertyCategories, getPropertyLocations } from "../../api/propertyApi";
import { createSavedSearch, getMapPins } from "../../api/platformApi";
import CategoryTabs from "../../components/listings/CategoryTabs";
import FinderFilters from "../../components/listings/FinderFilters";
import ListingResults from "../../components/listings/ListingResults";
import {
  SORT_OPTIONS, activeFilterCount, apiFilters, appliedFilters, filtersToQuery, propertyTypeLabel, tabLabel,
} from "../../constants/finder";
import useListingSearch from "../../hooks/useListingSearch";
import useSavedProperties from "../../hooks/useSavedProperties";
import { COMPARE_KEY, toggleCompare, useLocalList } from "../../utils/localLists";
import { priceSuffix } from "../../utils/priceUnit";
import SiteLayout from "../SiteLayout";
import { RENT_LEASE_LABEL } from "../../constants/categories";
import OsmMap from "../map/OsmMap";
import useGate from "../useGate";
import { inr, inrWords } from "../tools/calc";
import "../../components/listings/listings.css";
import "../../components/pages/Properties/Properties.css";
import "./pages.css";

const initialView = () => {
  try {
    return new URLSearchParams(window.location.search).get("view") === "map" ? "map" : "grid";
  } catch {
    return "grid";
  }
};

const SCROLL_KEY = "homlyo:search-scroll";

// Readable chips for the active filters; removing one clears its key(s).
const CHIP_RULES = [
  [["purpose"], (f) => ({ sale: "For sale", rent: RENT_LEASE_LABEL, lease: "For lease" })[f.purpose] || f.purpose],
  [["property_type"], (f) => propertyTypeLabel(f.property_type) || f.property_type],
  [["min_price", "max_price"], (f) => (f.min_price && f.max_price ? `${inrWords(f.min_price)} - ${inrWords(f.max_price)}`
    : f.min_price ? `From ${inrWords(f.min_price)}` : `Up to ${inrWords(f.max_price)}`)],
  [["min_bedrooms", "max_bedrooms"], (f) => `${f.min_bedrooms || 1}+ bedrooms`],
  [["min_bathrooms"], (f) => `${f.min_bathrooms}+ bathrooms`],
  [["min_area", "max_area"], (f) => (f.min_area && f.max_area ? `${f.min_area}-${f.max_area} sq.ft`
    : f.min_area ? `From ${f.min_area} sq.ft` : `Up to ${f.max_area} sq.ft`)],
  [["state"], (f) => f.state], [["city"], (f) => f.city], [["locality"], (f) => f.locality],
  [["pincode"], (f) => `PIN ${f.pincode}`], [["project"], (f) => `Project: ${f.project}`],
  [["furnishing"], (f) => ({ unfurnished: "Unfurnished", semi: "Semi-furnished", fully: "Fully furnished" })[f.furnishing] || f.furnishing],
  [["status"], (f) => f.status], [["availability"], (f) => f.availability.replace(/_/g, " ")],
  [["possession_by"], (f) => `Possession by ${f.possession_by}`], [["facing"], (f) => `${f.facing} facing`],
  [["min_parking"], (f) => `${f.min_parking}+ parking`], [["amenities"], (f) => `Amenities: ${f.amenities.split(",").length}`],
  [["negotiable"], () => "Negotiable"],
];

export function FilterChips({ filters, update }) {
  const chips = CHIP_RULES.filter(([keys]) => keys.some((k) => filters[k])).map(([keys, label]) => ({ keys, text: label(filters) }));
  if (chips.length === 0) return null;
  return (
    <ul className="sr-chips" aria-label="Active filters">
      {chips.map(({ keys, text }) => (
        <li key={keys.join()}>
          <button type="button" className="sr-chip" onClick={() => update(Object.fromEntries(keys.map((k) => [k, ""])))}
            aria-label={`Remove filter: ${text}`}>
            {text} <X size={14} aria-hidden="true" />
          </button>
        </li>
      ))}
      {chips.length > 1 && (
        <li>
          <button type="button" className="st-link" onClick={() => update(Object.fromEntries(chips.flatMap((c) => c.keys).map((k) => [k, ""])))}>
            Clear all
          </button>
        </li>
      )}
    </ul>
  );
}

/** Saved-property toggles need a session; guests get the sign-in prompt. */
function useSavedForAuth(isAuthenticated) {
  const saved = useSavedProperties({ enabled: isAuthenticated });
  return isAuthenticated ? saved : null;
}

/**
 * Public property search - anyone can browse; saving, alerts and contact
 * need an account. Filters live in the URL (shareable). Map view plots the
 * listings on this page that have a map position.
 */
export default function SearchPage({ navigateTo }) {
  const { isAuthenticated } = useAuth();
  const search = useListingSearch();
  const { filters, update, clearFilters, items } = search;
  const saved = useSavedForAuth(isAuthenticated);
  const [requireAuth, modal] = useGate(navigateTo, {
    message: "Sign in or create a free account to save properties and searches, and get alerts.",
  });
  const compareList = useLocalList(COMPARE_KEY);
  const [locations, setLocations] = useState(null);
  const [counts, setCounts] = useState(null);
  const [showFilters, setShowFilters] = useState(false);
  const [view, setView] = useState(initialView);
  // Keep the view in the URL too, so refresh, Back and shared links reopen the
  // map. (useListingSearch rewrites the query from the filters alone.)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if ((params.get("view") === "map") === (view === "map")) return;
    if (view === "map") params.set("view", "map");
    else params.delete("view");
    const qs = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [view, filters]);
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState("");
  const [saveOpen, setSaveOpen] = useState(false);
  const filterCount = activeFilterCount(filters);

  useEffect(() => {
    getPropertyLocations().then(setLocations).catch(() => setLocations(null));
    getPropertyCategories()
      .then((rows) => setCounts(Object.fromEntries((Array.isArray(rows) ? rows : []).map((c) => [c.key, c.count]))))
      .catch(() => setCounts(null));
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(""), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const open = useCallback((id) => {
    try {
      sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ at: window.location.search, y: window.scrollY }));
    } catch {
      /* private mode */
    }
    navigateTo(`property/${id}`);
  }, [navigateTo]);

  // Coming back from a listing: return to where the visitor was.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || search.status !== "ready") return;
    restored.current = true;
    try {
      const saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) || "null");
      sessionStorage.removeItem(SCROLL_KEY);
      if (saved && saved.at === window.location.search && saved.y > 0) {
        requestAnimationFrame(() => window.scrollTo({ top: saved.y, behavior: "instant" }));
      }
    } catch {
      /* ignore */
    }
  }, [search.status]);

  // Map view: every match with a map position, not just this page.
  const pinQuery = useMemo(() => {
    const f = { ...apiFilters(filters), page: "", ordering: "" };
    return filtersToQuery(f);
  }, [filters]);
  const [pins, setPins] = useState({ status: "idle", results: [], count: 0, truncated: false });
  useEffect(() => {
    if (view !== "map") return undefined;
    let off = false;
    setPins((p) => ({ ...p, status: "loading" }));
    const t = setTimeout(() => {
      getMapPins(pinQuery)
        .then((d) => !off && setPins({ status: "ready", results: d?.results || [], count: d?.count || 0, truncated: Boolean(d?.truncated) }))
        .catch(() => !off && setPins({ status: "error", results: [], count: 0, truncated: false }));
    }, 250);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [view, pinQuery]);
  const compareIds = useMemo(() => new Set(compareList.map((c) => c.id)), [compareList]);
  const compare = useMemo(() => ({
    isOn: (id) => compareIds.has(id),
    toggle: (p) => {
      const r = toggleCompare(p);
      setToast(r.ok ? (r.added ? `Added to compare (${compareIds.size + 1})` : "Removed from compare") : r.reason);
    },
  }), [compareIds]);

  const guestSaved = useMemo(() => ({
    isSaved: () => false,
    busyId: null,
    toggle: () => requireAuth(null, "search"),
  }), [requireAuth]);

  const points = useMemo(() => pins.results.map((p) => ({
    id: p.id,
    lat: p.latitude,
    lng: p.longitude,
    short: p.price ? inrWords(p.price).replace("₹", "₹ ").replace(" lakh", "L").replace(" crore", "Cr") : "•",
    label: `${p.title}, ${p.city || ""}${p.price ? `, ${inrWords(p.price)}` : ""}`,
  })), [pins.results]);
  const pinIds = useMemo(() => new Set(points.map((p) => p.id)), [points]);
  const withoutPinItems = items.filter((p) => !pinIds.has(p.id) && (p.latitude === null || p.latitude === undefined));
  const selectedPin = pins.results.find((p) => p.id === selected);

  const openSave = () => {
    if (!isAuthenticated) {
      requireAuth(null, "search");
      return;
    }
    setSaveOpen(true);
  };

  return (
    <SiteLayout navigateTo={navigateTo} active={filters.category === "rent" || filters.category === "lease" ? "rent" : "buy"}>
      <section className="sr-head">
        <div className="st-wrap">
          <p className="st-eyebrow">Search</p>
          <h1 className="st-h2">{tabLabel(filters.category)}</h1>
          <CategoryTabs value={filters.category} onChange={(category) => update({ category })} counts={counts} />
          <div className="sr-bar">
            <label className="sr-bar__q">
              <Search size={18} aria-hidden="true" />
              <span className="sr-only">Search by title, address, locality, city, PIN code or project</span>
              <input
                type="search"
                value={filters.q}
                onChange={(e) => update({ q: e.target.value.slice(0, 100) })}
                placeholder="City, locality, project or keyword"
              />
            </label>
            <label className="sr-only" htmlFor="sr-sort">Sort</label>
            <select id="sr-sort" className="st-select sr-bar__sort" value={filters.ordering}
              onChange={(e) => update({ ordering: e.target.value })}>
              {SORT_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
            <button type="button" className={`st-btn st-btn--ghost${showFilters ? " is-on" : ""}`}
              aria-expanded={showFilters} aria-controls="sr-filters" onClick={() => setShowFilters((s) => !s)}>
              <SlidersHorizontal size={16} aria-hidden="true" /> Filters{filterCount ? ` (${filterCount})` : ""}
            </button>
            <div className="sr-view" role="group" aria-label="View">
              <button type="button" className={`st-chip${view === "grid" ? " is-on" : ""}`} aria-pressed={view === "grid"} onClick={() => setView("grid")}>
                <LayoutGrid size={15} aria-hidden="true" /> List
              </button>
              <button type="button" className={`st-chip${view === "map" ? " is-on" : ""}`} aria-pressed={view === "map"} onClick={() => setView("map")}>
                <MapIcon size={15} aria-hidden="true" /> Map
              </button>
            </div>
            <button type="button" className="st-btn st-btn--ink" onClick={openSave} disabled={filterCount === 0 && !filters.category}
              title={filterCount === 0 && !filters.category ? "Choose a category or a filter first" : undefined}>
              <BellRing size={16} aria-hidden="true" /> Save search
            </button>
          </div>
          <FilterChips filters={filters} update={update} />
          {showFilters && (
            <div id="sr-filters" className="sr-filters st-card">
              <FinderFilters filters={filters} update={update} onClear={clearFilters} locations={locations} idPrefix="sr" />
            </div>
          )}
        </div>
      </section>

      <section className="st-section sr-results" id="listing-results">
        <div className="st-wrap">
          {view === "map" ? (
            <div className="sr-map">
              <div className="sr-map__map">
                <OsmMap points={points} selectedId={selected} onSelect={setSelected} height={560} label="Search results map" />
                <p className="st-help" aria-live="polite">
                  {pins.status === "loading" && "Loading map positions…"}
                  {pins.status === "error" && "Map positions couldn’t be loaded. The list still works."}
                  {pins.status === "ready" && (pins.truncated
                    ? `Showing the newest ${points.length} of ${pins.count} matches with a map position. Narrow the search to see the rest.`
                    : `${pins.count} match${pins.count === 1 ? "" : "es"} with a map position.`)}
                  {" "}Positions are set by the lister.
                </p>
              </div>
              <div className="sr-map__side">
                {selectedPin ? (
                  <div className="st-card sr-pin">
                    {selectedPin.verified && <span className="sr-pin__badge">Legally verified</span>}
                    <strong>{selectedPin.title}</strong>
                    <span>{[selectedPin.locality, selectedPin.city].filter(Boolean).join(", ")} · {propertyTypeLabel(selectedPin.property_type)}</span>
                    <em>{selectedPin.price ? inr(selectedPin.price) + priceSuffix(selectedPin) : ""}</em>
                    <button type="button" className="st-btn st-btn--violet st-btn--sm" onClick={() => open(selectedPin.id)}>View property</button>
                  </div>
                ) : (
                  <div className="st-note">Select a pin to see the property.</div>
                )}
                {withoutPinItems.length > 0 && (
                  <>
                    <h2 className="st-h3">On this page, without a map position</h2>
                    <ListingResults search={{ ...search, items: withoutPinItems }}
                      saved={saved || guestSaved} onOpen={open} compare={compare} emptyTitle="" emptyMessage="" />
                  </>
                )}
              </div>
            </div>
          ) : (
            <ListingResults
              search={search}
              saved={saved || guestSaved}
              onOpen={open}
              compare={compare}
              hasFilters={filterCount > 0 || Boolean(filters.q)}
              onClearFilters={() => { clearFilters(); update({ q: "" }); }}
              emptyAction={
                <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("add-property")}>List a property</button>
              }
            />
          )}
          <p className="st-help sr-disclaimer">
            Listings are published by owners, agents and builders and are not checked by HOMLYO unless they show
            “Legally verified”. Prices are in Indian Rupees.
          </p>
        </div>
      </section>

      {compareList.length > 0 && (
        <div className="sr-comparebar" role="region" aria-label="Compare">
          <span>{compareList.length} selected to compare</span>
          <button type="button" className="st-btn st-btn--light st-btn--sm" onClick={() => navigateTo("compare")}>Compare now</button>
        </div>
      )}

      {saveOpen && (
        <SaveSearchDialog
          filters={appliedFilters(filters)}
          onClose={() => setSaveOpen(false)}
          onSaved={() => { setSaveOpen(false); setToast("Search saved. We’ll notify you about new matches."); }}
          navigateTo={navigateTo}
        />
      )}
      {toast && <div className="st-toast" role="status">{toast}</div>}
      {modal}
    </SiteLayout>
  );
}

function SaveSearchDialog({ filters, onClose, onSaved }) {
  const suggested = [tabLabel(filters.category), filters.city, filters.q].filter(Boolean).join(" · ").slice(0, 80);
  const [name, setName] = useState(suggested || "My search");
  const [alerts, setAlerts] = useState(true);
  const [email, setEmail] = useState("off");
  const [state, setState] = useState({ busy: false, error: "" });

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async (e) => {
    e.preventDefault();
    setState({ busy: true, error: "" });
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([k, v]) => v && k !== "page"));
      await createSavedSearch({ name: name.trim(), params, alerts_enabled: alerts, email_frequency: alerts ? email : "off" });
      onSaved();
    } catch (err) {
      const d = err?.data?.errors || err?.data || {};
      const first = typeof d === "object" ? Object.values(d).flat()[0] : "";
      setState({ busy: false, error: (typeof first === "string" && first) || err?.message || "Couldn’t save this search." });
    }
  };

  return (
    <div className="st-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="st-modal" role="dialog" aria-modal="true" aria-labelledby="ss-title">
        <div className="st-modal__head">
          <h2 id="ss-title">Save this search</h2>
          <button type="button" className="st-iconbtn" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>
        <form className="st-form" onSubmit={submit}>
          <div className="st-field">
            <label htmlFor="ss-name">Name</label>
            <input id="ss-name" className="st-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          <label className="sr-check">
            <input type="checkbox" checked={alerts} onChange={(e) => setAlerts(e.target.checked)} />
            Notify me in HOMLYO when new listings match (checked about once an hour)
          </label>
          {alerts && (
            <div className="st-field">
              <label htmlFor="ss-email">Also e-mail me</label>
              <select id="ss-email" className="st-input" value={email} onChange={(e) => setEmail(e.target.value)}>
                <option value="off">No e-mail</option>
                <option value="daily">A daily digest</option>
                <option value="weekly">A weekly digest</option>
              </select>
              <span className="st-help">One e-mail covering all your saved searches, only when there’s something new. Change it any time.</span>
            </div>
          )}
          {state.error && <p className="st-error" role="alert">{state.error}</p>}
          <div className="pg-ctas">
            <button type="submit" className="st-btn st-btn--violet" disabled={state.busy || !name.trim()}>
              {state.busy ? "Saving…" : "Save search"}
            </button>
            <button type="button" className="st-btn st-btn--ghost" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}
