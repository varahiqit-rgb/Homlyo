import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, Briefcase, Building2, GitCompareArrows, Layers, MapPin, Trash2, X } from "lucide-react";

import { getProperties, getPropertyDetails } from "../../api/propertyApi";
import { formatPricePerSqft } from "../../utils/pricePerSqft";
import { priceSuffix } from "../../utils/priceUnit";
import { getPublicProfessional } from "../../api/platformApi";
import { factRows } from "../../components/pages/PropertyDetails/factRows";
import PropertyCard from "../../components/ui/PropertyCard";
import PropertyImage from "../../components/ui/PropertyImage";
import { CardSkeletonGrid } from "../../components/ui/States";
import { propertyTypeLabel } from "../../constants/finder";
import { categoryLabel } from "../../constants/categories";
import { asList } from "../../utils/format";
import {
  COMPARE_KEY, RECENT_KEY, clearCompare, clearRecent, removeCompare, toggleCompare, useLocalList,
} from "../../utils/localLists";
import SiteLayout, { PageHero } from "../SiteLayout";
import Visual from "../media/Visual";
import { inrWords } from "../tools/calc";
import "../../components/listings/listings.css";
import "./pages.css";
import { displayLabel } from "../../utils/displayLabel";

// ---------------------------------------------------------------- Compare
export function ComparePage({ navigateTo }) {
  const list = useLocalList(COMPARE_KEY);
  const ids = list.map((x) => x.id).join(",");
  const [rows, setRows] = useState({ status: "loading", items: [] });

  useEffect(() => {
    let off = false;
    if (!ids) {
      setRows({ status: "ready", items: [] });
      return undefined;
    }
    setRows((r) => ({ ...r, status: "loading" }));
    Promise.allSettled(ids.split(",").map((id) => getPropertyDetails(id))).then((res) => {
      if (off) return;
      const items = res.map((r, i) => (r.status === "fulfilled" ? r.value : { id: Number(ids.split(",")[i]), missing: true }));
      setRows({ status: "ready", items });
    });
    return () => {
      off = true;
    };
  }, [ids]);

  // Every fact any compared listing has, in a stable order.
  const table = useMemo(() => {
    const present = rows.items.filter((p) => !p.missing);
    const keys = [];
    const per = present.map((p) => {
      const m = new Map([
        ["Price", inrWords(p.price) + priceSuffix(p)],
        ["Type", propertyTypeLabel(p.property_type) || displayLabel(p.property_type_display)],
        ["Purpose", displayLabel(p.purpose_display)],
        ["Location", [p.locality, p.city].filter(Boolean).join(", ")],
        ["Bedrooms", p.bedrooms || null],
        ["Bathrooms", p.bathrooms || null],
        // Each listing's own rate (sale: price / area; rent: monthly rent / area).
        ["Price per sq.ft", formatPricePerSqft(p)],
        ...factRows(p),
        ["Amenities", (p.amenities || []).length ? `${p.amenities.length} listed` : null],
        ["Legally verified", p.is_verified ? "Yes" : "No"],
      ]);
      for (const k of m.keys()) if (!keys.includes(k)) keys.push(k);
      return m;
    });
    return { keys, per, present };
  }, [rows.items]);

  return (
    <SiteLayout navigateTo={navigateTo}>
      <PageHero
        eyebrow="Compare"
        title="Compare properties"
        lede="Up to four properties side by side. Your selection is kept on this device only."
        crumbs={[{ label: "Home", to: "home" }, { label: "Compare" }]}
        navigateTo={navigateTo}
      />
      <section className="st-section">
        <div className="st-wrap">
          {rows.status === "loading" && <CardSkeletonGrid count={Math.max(list.length, 2)} />}
          {rows.status === "ready" && list.length === 0 && (
            <div className="st-card pg-emptycard">
              <GitCompareArrows size={28} aria-hidden="true" />
              <h2 className="st-h3">Nothing to compare yet</h2>
              <p className="st-muted">Use the compare button on any property card or page to add it here.</p>
              <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("search")}>Find properties</button>
            </div>
          )}
          {rows.status === "ready" && table.present.length > 0 && (
            <>
              <div className="cmp-wrap" role="region" aria-label="Comparison table" tabIndex={0}>
                <table className="cmp">
                  <thead>
                    <tr>
                      <th scope="col"><span className="sr-only">Detail</span></th>
                      {table.present.map((p) => (
                        <th key={p.id} scope="col">
                          <div className="cmp__head">
                            <button type="button" className="cmp__img" onClick={() => navigateTo(`property/${p.id}`)} aria-label={`Open ${p.title}`}>
                              {p.image ? <PropertyImage property={p} sizes="260px" /> : <Building2 size={28} aria-hidden="true" />}
                            </button>
                            <button type="button" className="st-link" onClick={() => navigateTo(`property/${p.id}`)}>{p.title}</button>
                            <button type="button" className="cmp__rm" onClick={() => removeCompare(p.id)} aria-label={`Remove ${p.title}`}>
                              <X size={14} /> Remove
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.keys.map((k) => (
                      <tr key={k}>
                        <th scope="row">{k}</th>
                        {table.per.map((m, i) => <td key={table.present[i].id}>{m.get(k) ?? "—"}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pg-ctas" style={{ marginTop: "1rem" }}>
                <button type="button" className="st-btn st-btn--ghost" onClick={clearCompare}><Trash2 size={16} /> Clear all</button>
                <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("search")}>Add more</button>
              </div>
            </>
          )}
          {rows.items.some((p) => p.missing) && (
            <p className="st-note">
              Some properties are no longer available and were skipped.{" "}
              <button type="button" className="st-link" onClick={() => rows.items.filter((p) => p.missing).forEach((p) => removeCompare(p.id))}>Remove them</button>
            </p>
          )}
        </div>
      </section>
    </SiteLayout>
  );
}

// ---------------------------------------------------------------- Recently viewed
export function RecentPage({ navigateTo }) {
  const list = useLocalList(RECENT_KEY);
  return (
    <SiteLayout navigateTo={navigateTo}>
      <PageHero
        eyebrow="On this device"
        title="Recently viewed"
        lede="The last properties you opened in this browser. Nothing here is stored on HOMLYO’s servers."
        crumbs={[{ label: "Home", to: "home" }, { label: "Recently viewed" }]}
        navigateTo={navigateTo}
      />
      <section className="st-section">
        <div className="st-wrap">
          {list.length === 0 ? (
            <div className="st-card pg-emptycard">
              <h2 className="st-h3">No recently viewed properties</h2>
              <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("search")}>Start searching</button>
            </div>
          ) : (
            <>
              <ul className="pg-recent">
                {list.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => navigateTo(`property/${r.id}`)}>
                      <strong>{r.title}</strong>
                      <span><MapPin size={13} aria-hidden="true" /> {[r.locality, r.city].filter(Boolean).join(", ") || "—"}</span>
                      {r.price && <span className="pg-recent__price">{inrWords(r.price)}</span>}
                    </button>
                    <button type="button" className="st-chip" onClick={() => toggleCompare(r)}>
                      <GitCompareArrows size={14} aria-hidden="true" /> Compare
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className="st-btn st-btn--ghost" onClick={clearRecent}><Trash2 size={16} /> Clear history</button>
            </>
          )}
        </div>
      </section>
    </SiteLayout>
  );
}

// ---------------------------------------------------------------- Projects
export function ProjectsPage({ navigateTo }) {
  const [state, setState] = useState({ status: "loading", items: [] });
  useEffect(() => {
    getProperties("category=new_projects&page_size=48&ordering=newest")
      .then((d) => setState({ status: "ready", items: asList(d) }))
      .catch(() => setState({ status: "error", items: [] }));
  }, []);

  // Group listings by declared project name.
  const groups = useMemo(() => {
    const m = new Map();
    for (const p of state.items) {
      const key = (p.project_name || "").trim() || "Other new-project listings";
      if (!m.has(key)) m.set(key, []);
      m.get(key).push(p);
    }
    return [...m.entries()];
  }, [state.items]);

  return (
    <SiteLayout navigateTo={navigateTo} active="projects">
      <PageHero
        tone="discover"
        eyebrow={categoryLabel("new_projects")}
        title="New and under-construction projects"
        lede="Listings their owners, agents or builders have marked as part of a new project, grouped by project. Check the RERA registration before you book."
        crumbs={[{ label: "Home", to: "home" }, { label: "Projects" }]}
        navigateTo={navigateTo}
      >
        <div className="pg-ctas">
          <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("search?category=new_projects")}>Search with filters</button>
          <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("guides/new-projects")}>Checking a new project</button>
        </div>
      </PageHero>
      <section className="st-section">
        <div className="st-wrap">
          {state.status === "loading" && <CardSkeletonGrid count={4} />}
          {state.status === "error" && <p className="st-note">Projects couldn’t be loaded. Please try again.</p>}
          {state.status === "ready" && groups.length === 0 && (
            <div className="pg-split">
              <div className="st-card pg-emptycard">
                <Layers size={28} aria-hidden="true" />
                <h2 className="st-h3">No new-project listings yet</h2>
                <p className="st-muted">Builders can list project units and apply for a verified builder profile.</p>
                <div className="pg-ctas">
                  <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("add-property")}>List a project unit</button>
                  <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("professional")}>Builder profile</button>
                </div>
              </div>
              <Visual category="new-projects" mood="dusk" seed={51} className="pg-art" alt="Tower under construction" />
            </div>
          )}
          {groups.map(([name, items]) => {
            const builder = items.find((p) => p.verified_professional?.kind === "builder")?.verified_professional;
            const cities = [...new Set(items.map((p) => p.city).filter(Boolean))].join(", ");
            return (
              <section key={name} className="pj-group" aria-label={name}>
                <header className="pj-group__head">
                  <div>
                    <h2 className="st-h3">{name}</h2>
                    <p className="st-muted st-small">
                      {items.length} listing{items.length === 1 ? "" : "s"}{cities ? ` · ${cities}` : ""}
                    </p>
                  </div>
                  {builder && (
                    <button type="button" className="st-pill st-pill--verify pj-builder" onClick={() => navigateTo(`professional/${builder.id}`)}>
                      <Briefcase size={13} /> Verified builder: {builder.display_name}
                    </button>
                  )}
                  {name !== "Other new-project listings" && (
                    <button type="button" className="st-link" onClick={() => navigateTo(`search?category=new_projects&project=${encodeURIComponent(name)}`)}>
                      All units →
                    </button>
                  )}
                </header>
                <div className="ap-propgrid hp-grid4">
                  {items.slice(0, 4).map((p) => (
                    <PropertyCard key={p.id} property={p} onOpen={(id) => navigateTo(`property/${id}`)} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </section>
    </SiteLayout>
  );
}

// ---------------------------------------------------------------- Professional (public)
export function ProfessionalPublicPage({ navigateTo, id }) {
  const [state, setState] = useState({ status: "loading", pro: null, listings: [] });
  useEffect(() => {
    let off = false;
    getPublicProfessional(id)
      .then((pro) => !off && setState({ status: "ready", pro, listings: [] }))
      .catch(() => !off && setState({ status: "missing", pro: null, listings: [] }));
    return () => {
      off = true;
    };
  }, [id]);
  const pro = state.pro;
  return (
    <SiteLayout navigateTo={navigateTo} active="verify">
      {state.status === "loading" && <section className="st-section"><div className="st-wrap"><CardSkeletonGrid count={2} /></div></section>}
      {state.status === "missing" && (
        <PageHero title="Profile not available" lede="This profile isn’t verified or no longer exists." navigateTo={navigateTo}
          crumbs={[{ label: "Home", to: "home" }, { label: "Professional" }]} />
      )}
      {pro && (
        <PageHero
          tone="verify"
          eyebrow={displayLabel(pro.kind_display)}
          title={pro.display_name}
          lede={pro.about || (pro.company_name ? `${pro.company_name}, ${pro.city}` : pro.city)}
          crumbs={[{ label: "Home", to: "home" }, { label: "Verified professionals", to: "verify" }, { label: pro.display_name }]}
          navigateTo={navigateTo}
        >
          <div className="pp-badges">
            <span className="st-pill st-pill--verify"><BadgeCheck size={13} /> Verified by HOMLYO</span>
            {pro.company_name && <span className="st-pill">{pro.company_name}</span>}
            {pro.rera_number && <span className="st-pill">RERA {pro.rera_number}</span>}
            <span className="st-pill"><MapPin size={12} /> {[pro.city, pro.state].filter(Boolean).join(", ")}</span>
            {pro.years_experience !== null && pro.years_experience !== undefined && <span className="st-pill">{pro.years_experience} years’ experience</span>}
          </div>
          <p className="st-help" style={{ marginTop: "0.8rem" }}>
            HOMLYO reviewed this professional’s registration and company documents. Always confirm a RERA number on your state’s RERA website.
            {pro.listing_count ? ` ${pro.listing_count} listing${pro.listing_count === 1 ? "" : "s"} on HOMLYO.` : ""}
          </p>
        </PageHero>
      )}
    </SiteLayout>
  );
}
