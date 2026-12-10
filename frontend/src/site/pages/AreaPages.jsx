import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, Building2, Calculator, Home, IndianRupee, MapPin, Search } from "lucide-react";

import { getProperties } from "../../api/propertyApi";
import { getAreaStats, getLocations } from "../../api/platformApi";
import PropertyCard from "../../components/ui/PropertyCard";
import { CardSkeletonGrid } from "../../components/ui/States";
import { propertyTypeLabel } from "../../constants/finder";
import { asList } from "../../utils/format";
import Visual from "../media/Visual";
import { CountUp } from "../Motion";
import SiteLayout, { PageHero } from "../SiteLayout";
import { inr } from "../tools/calc";
import "../../components/listings/listings.css";
import "./pages.css";
import "./areas.css";

const slugify = (v) => String(v || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** "pune" -> {city:"pune"}; "pune_baner" -> {city:"pune", locality:"baner"} */
const parseSlug = (slug) => {
  const [city, locality = ""] = String(slug || "").split("_");
  return { city, locality };
};
const areaLink = (city, locality) => `area/${slugify(city)}${locality ? `_${slugify(locality)}` : ""}`;

// ---------------------------------------------------------------- /areas
export function AreasHub({ navigateTo }) {
  const [state, setState] = useState({ status: "loading", states: [] });
  const [filter, setFilter] = useState("");
  useEffect(() => {
    getLocations()
      .then((d) => setState({ status: "ready", states: (d?.states || []).filter((s) => s.cities?.length) }))
      .catch(() => setState({ status: "error", states: [] }));
  }, []);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return state.states;
    return state.states
      .map((s) => ({ ...s, cities: s.cities.filter((c) => c.name.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)) }))
      .filter((s) => s.cities.length);
  }, [state.states, filter]);

  return (
    <SiteLayout navigateTo={navigateTo}>
      <PageHero
        tone="discover"
        eyebrow="Explore by area"
        title="Cities and localities on HOMLYO"
        lede="Every area here has live listings. Open one to see what’s listed, typical asking prices per sq.ft, and the localities inside it."
        crumbs={[{ label: "Home", to: "home" }, { label: "Areas" }]}
        navigateTo={navigateTo}
      >
        <label className="ar-filter">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Filter cities</span>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by city or state" maxLength={60} />
        </label>
      </PageHero>
      <section className="st-section">
        <div className="st-wrap">
          {state.status === "loading" && <CardSkeletonGrid count={6} />}
          {state.status === "error" && <p className="st-note">Areas couldn’t be loaded. Please try again.</p>}
          {state.status === "ready" && shown.length === 0 && (
            <p className="st-note">{filter ? "No city matches that filter." : "No listings yet."}</p>
          )}
          <div className="ar-states">
            {shown.map((s) => (
              <section key={s.code} className="ar-state" aria-label={s.name}>
                <h2 className="st-h3">{s.name} <small>{s.count} listing{s.count === 1 ? "" : "s"}</small></h2>
                <div className="ar-chips">
                  {s.cities.map((c) => (
                    <button key={c.name} type="button" className="ar-chip" onClick={() => navigateTo(areaLink(c.name))}>
                      <MapPin size={14} aria-hidden="true" /> {c.name} <span>{c.count}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}

// City name -> photo key, so old and alternative names find the same photo.
const CITY_ALIASES = { "new-delhi": "delhi", bangalore: "bengaluru", calcutta: "kolkata", madras: "chennai", bombay: "mumbai" };
const cityPhotoKey = (name) => {
  const k = String(name || "").toLowerCase().trim().replace(/[^a-z]+/g, "-");
  return CITY_ALIASES[k] || k;
};

// ---------------------------------------------------------------- /area/<city>[_<locality>]
export function AreaPage({ navigateTo, slug }) {
  const { city, locality } = parseSlug(slug);
  const [stats, setStats] = useState({ status: "loading", data: null });
  const [list, setList] = useState({ status: "loading", items: [] });

  useEffect(() => {
    let off = false;
    getAreaStats({ city, locality })
      .then((data) => !off && setStats({ status: "ready", data }))
      .catch(() => !off && setStats({ status: "error", data: null }));
    return () => {
      off = true;
    };
  }, [city, locality]);

  const d = stats.data;
  useEffect(() => {
    if (!d) return undefined;
    let off = false;
    const q = new URLSearchParams({ city: d.city, page_size: "8", ordering: "newest" });
    if (d.locality) q.set("locality", d.locality);
    getProperties(q.toString())
      .then((r) => !off && setList({ status: "ready", items: asList(r) }))
      .catch(() => !off && setList({ status: "error", items: [] }));
    return () => {
      off = true;
    };
  }, [d]);

  const place = d ? [d.locality, d.city].filter(Boolean).join(", ") : "";
  const searchLink = d ? `search?${new URLSearchParams({ city: d.city, ...(d.locality ? { locality: d.locality } : {}) })}` : "search";
  const crumbs = [{ label: "Home", to: "home" }, { label: "Areas", to: "areas" }];
  if (d?.locality) crumbs.push({ label: d.city, to: areaLink(d.city) }, { label: d.locality });
  else if (d) crumbs.push({ label: d.city });

  return (
    <SiteLayout navigateTo={navigateTo}>
      {stats.status === "loading" && <section className="st-section"><div className="st-wrap"><div className="pp-skeleton" /></div></section>}
      {stats.status === "error" && (
        <PageHero title="Area not available" lede="We couldn’t load this area. Check the link or browse all areas." navigateTo={navigateTo} crumbs={crumbs}>
          <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("areas")}>All areas</button>
        </PageHero>
      )}
      {d && (
        <>
          <PageHero
            tone="discover"
            eyebrow={d.locality ? `Locality in ${d.city}` : d.state || "City"}
            title={`Property in ${place}`}
            lede={d.count
              ? `${d.count} live listing${d.count === 1 ? "" : "s"} on HOMLYO${d.verified ? `, ${d.verified} legally verified` : ""}. Figures below come only from these listings.`
              : "No live listings here yet. Save a search and we’ll tell you when one appears."}
            crumbs={crumbs}
            navigateTo={navigateTo}
          >
            <div className="pg-ctas">
              <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo(searchLink)}><Search size={16} /> Search {place}</button>
              <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo(`${searchLink}&view=map`)}><MapPin size={16} /> On the map</button>
            </div>
          </PageHero>

          <section className="st-section">
            <div className="st-wrap">
              {!d.locality && (
                <Visual category={`city-${cityPhotoKey(d.city)}`} className="ar-city-art" alt={`${d.city}`} />
              )}
              <div className="ar-stats">
                <Stat icon={Home} label="Live listings" value={<CountUp value={d.count} />} />
                <Stat icon={BadgeCheck} label="Legally verified" value={<CountUp value={d.verified} />} tone="verify" />
                <PriceStat icon={IndianRupee} label="Asking price per sq.ft (sale)" s={d.sale_per_sqft} min={d.min_sample}
                  fmt={(v) => `₹${v.toLocaleString("en-IN")}`} />
                <PriceStat icon={Building2} label="Monthly rent asked" s={d.rent_monthly} min={d.min_sample} fmt={(v) => inr(v)} />
              </div>
              <p className="st-help ar-method">
                Price per sq.ft is a listing’s asking price divided by its area; it changes from locality to locality, which is
                why every listing below shows its own rate. Asking prices set by listers, not sale prices or valuations. Median, lowest and highest of current listings; shown only when at
                least {d.min_sample} comparable listings exist. Check registered sale values with your state’s registration department.
              </p>

              {Object.keys(d.by_type).length > 0 && (
                <div className="ar-block">
                  <h2 className="st-h3">What’s listed</h2>
                  <div className="ar-chips">
                    {Object.entries(d.by_type).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                      <button key={k} type="button" className="ar-chip"
                        onClick={() => navigateTo(`${searchLink}&property_type=${k}`)}>
                        {propertyTypeLabel(k) || k} <span>{n}</span>
                      </button>
                    ))}
                    {Object.entries(d.by_purpose).map(([k, n]) => (
                      <button key={k} type="button" className="ar-chip ar-chip--soft" onClick={() => navigateTo(`${searchLink}&purpose=${k}`)}>
                        For {k} <span>{n}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!d.locality && d.localities.length > 0 && (
                <div className="ar-block">
                  <h2 className="st-h3">Localities in {d.city}</h2>
                  <div className="ar-chips">
                    {d.localities.map((l) => (
                      <button key={l.name} type="button" className="ar-chip" onClick={() => navigateTo(areaLink(d.city, l.name))}>
                        <MapPin size={14} aria-hidden="true" /> {l.name} <span>{l.count}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="ar-block">
                <div className="st-sechead">
                  <h2 className="st-h3">Newest in {place}</h2>
                  {d.count > 8 && <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo(searchLink)}>See all {d.count}</button>}
                </div>
                {list.status === "loading" && <CardSkeletonGrid count={4} />}
                {list.status === "ready" && list.items.length === 0 && <p className="st-note">No listings here yet.</p>}
                <div className="ap-propgrid hp-grid4">
                  {list.items.map((p) => <PropertyCard key={p.id} property={p} onOpen={(id) => navigateTo(`property/${id}`)} />)}
                </div>
              </div>

              <div className="ar-next">
                <button type="button" className="st-card-link" onClick={() => navigateTo("guides/locality")}>
                  <MapPin size={20} aria-hidden="true" /><span><strong>Checking a locality</strong><small>What to look at before you commit</small></span>
                </button>
                <button type="button" className="st-card-link" onClick={() => navigateTo("tools/price")}>
                  <Calculator size={20} aria-hidden="true" /><span><strong>Price per sq.ft calculator</strong><small>Compare a listing with the area</small></span>
                </button>
                <button type="button" className="st-card-link" onClick={() => navigateTo("tools/stamp-duty")}>
                  <IndianRupee size={20} aria-hidden="true" /><span><strong>Stamp duty & registration</strong><small>One-time government charges</small></span>
                </button>
              </div>
            </div>
          </section>
        </>
      )}
    </SiteLayout>
  );
}

function Stat({ icon: Icon, label, value, tone = "discover" }) {
  return (
    <div className={`ar-stat ar-stat--${tone}`}>
      <span className="ar-stat__icon"><Icon size={18} aria-hidden="true" /></span>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function PriceStat({ icon: Icon, label, s, min, fmt }) {
  if (!s?.median) {
    return (
      <div className="ar-stat ar-stat--empty">
        <span className="ar-stat__icon"><Icon size={18} aria-hidden="true" /></span>
        <strong className="ar-stat__na">Not enough data</strong>
        <span>{label}: {s?.sample || 0} of {min} listings needed</span>
      </div>
    );
  }
  const pos = s.high > s.low ? ((s.median - s.low) / (s.high - s.low)) * 100 : 50;
  return (
    <div className="ar-stat">
      <span className="ar-stat__icon"><Icon size={18} aria-hidden="true" /></span>
      <strong>{fmt(s.median)}</strong>
      <span>{label}, median of {s.sample}</span>
      <div className="ar-range" aria-label={`Lowest ${fmt(s.low)}, median ${fmt(s.median)}, highest ${fmt(s.high)}`}>
        <div className="ar-range__track"><i style={{ left: `${pos}%` }} /></div>
        <div className="ar-range__labels"><small>{fmt(s.low)}</small><small>{fmt(s.high)}</small></div>
      </div>
    </div>
  );
}

