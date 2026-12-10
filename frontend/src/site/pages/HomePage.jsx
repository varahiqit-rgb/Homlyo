import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  Search, MapPin, BadgeCheck, ShieldCheck, Compass, ArrowRight, FileSearch, UserCheck,
  Flag, Ruler, Percent, CalendarDays, MessagesSquare, PhoneCall,
  Building2, Briefcase, CheckCircle2,
} from "lucide-react";

import { getProperties, getPropertyCategories } from "../../api/propertyApi";
import { getLocations } from "../../api/platformApi";
import { HOME_CATEGORIES } from "../../constants/categories";
import { asList } from "../../utils/format";
import { COMPARE_KEY, RECENT_KEY, toggleCompare, useLocalList } from "../../utils/localLists";
import PropertyCard from "../../components/ui/PropertyCard";
import { CardSkeletonGrid } from "../../components/ui/States";
import EnquirySection from "../../components/home/EnquirySection";
import SiteLayout from "../SiteLayout";
import { WhySection } from "./WhyHomlyo";
import Visual from "../media/Visual";
import HeroSlides from "../media/HeroSlides";
import { CountUp } from "../Motion";
import { inr, pricePerArea } from "../tools/calc";
import { GUIDES } from "../guides/guides";
import "../../components/home/Home.css";
import "./pages.css";
import "./home.css";

const HERO_WORDS = "Find a home you can trust, then keep it safe.".split(" ");

// The three services, as a strip along the bottom of the hero.
const PILLARS = [
  { key: "discover", Icon: Compass, title: "Discover", text: "Search owner-listed homes", to: "search" },
  { key: "verify", Icon: BadgeCheck, title: "Verify", text: "Legal check of the documents", to: "verify" },
  { key: "secure", Icon: ShieldCheck, title: "Secure", text: "Protection for what you own", to: "secure" },
];

const MODES = [
  { key: "buy", label: "Buy" },
  { key: "rent", label: "Rent" },
  { key: "new_projects", label: "Projects" },
  { key: "plots", label: "Plots" },
  { key: "commercial", label: "Commercial" },
  { key: "sell", label: "Sell" },
];

const TYPE_OPTIONS = [
  { key: "", label: "Any type" },
  { key: "apartment", label: "Apartment" },
  { key: "house", label: "Independent house" },
  { key: "villa", label: "Villa" },
  { key: "builder_floor", label: "Builder floor" },
  { key: "plot", label: "Plot" },
  { key: "office", label: "Office" },
  { key: "shop", label: "Shop / showroom" },
];

const CATEGORY_ART = {
  buy: ["apartments", "golden", 2], rent: ["interiors", "golden", 4], sell: ["houses", "dusk", 2],
  commercial: ["commercial", "day", 2], plots: ["plots-lands", "golden", 8],
  new_projects: ["new-projects", "dusk", 9], gated: ["gated-communities", "golden", 11],
};

/**
 * Public homepage ("Courtyard"). Everything shown is real: listing cards
 * come from the API, counts are live, tools compute in the browser. No
 * ratings, testimonials or invented statistics.
 */
export default function HomePage({ navigateTo }) {
  const [mode, setMode] = useState("buy");
  const [where, setWhere] = useState("");
  const [type, setType] = useState("");
  const [counts, setCounts] = useState({});
  const [latest, setLatest] = useState({ status: "loading", items: [] });
  const recent = useLocalList(RECENT_KEY);
  const compare = useLocalList(COMPARE_KEY);
  const [toast, setToast] = useState("");
  const heroRef = useRef(null);
  const [liveCount, setLiveCount] = useState(null);
  const [cities, setCities] = useState([]);

  useEffect(() => {
    let off = false;
    getPropertyCategories()
      .then((d) => {
        if (off) return;
        const list = Array.isArray(d) ? d : d?.categories || [];
        setCounts(Object.fromEntries(list.map((c) => [c.key, c.count])));
      })
      .catch(() => {});
    getProperties("status=available&page_size=8")
      .then((d) => {
        if (off) return;
        setLatest({ status: "ready", items: asList(d).slice(0, 8) });
        // Real total from the API; shown only when it is a number above zero.
        if (Number.isFinite(d?.count)) setLiveCount(d.count);
      })
      .catch(() => !off && setLatest({ status: "error", items: [] }));
    getLocations()
      .then((d) => {
        if (off) return;
        const all = (d?.states || []).flatMap((s) => (s.cities || []).map((c) => ({ ...c, state: s.name })));
        setCities(all.sort((a, b) => b.count - a.count).slice(0, 8));
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const submit = (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (mode === "sell") return navigateTo("add-property");
    params.set("category", mode);
    if (where.trim()) params.set("q", where.trim());
    if (type) params.set("property_type", type);
    navigateTo(`search?${params.toString()}`);
  };

  const onCompare = (p) => {
    const r = toggleCompare(p);
    if (!r.ok) setToast(r.reason);
    else setToast(r.added ? "Added to compare" : "Removed from compare");
  };
  const compareIds = useMemo(() => new Set(compare.map((c) => c.id)), [compare]);
  const openProperty = (id) => navigateTo(`property/${id}`);

  return (
    <SiteLayout navigateTo={navigateTo} overlay>
      {/* ------------------------------------------------ hero */}
      <section className="hp-hero hp-hero--full" ref={heroRef}>
        <HeroSlides navigateTo={navigateTo} hostRef={heroRef} />
        <div className="hp-hero__shade" aria-hidden="true" />
        <div className="st-wrap hp-hero__grid">
          <div className="hp-hero__copy">
            {liveCount > 0 && (
              <button type="button" className="hp-live hp-in" style={{ "--d": "0ms" }} onClick={() => navigateTo("search")}>
                <span className="hp-live__dot" aria-hidden="true" />
                <strong><CountUp value={liveCount} /></strong> live listing{liveCount === 1 ? "" : "s"} on HOMLYO
              </button>
            )}
            <p className="st-eyebrow hp-in" style={{ "--d": "60ms" }}>Discover · Verify · Secure</p>
            <h1 className="st-display hp-hero__title" aria-label={HERO_WORDS.join(" ")}>
              {HERO_WORDS.map((w, i) => (
                <Fragment key={i}>
                  <span className="hp-word" aria-hidden="true" style={{ "--d": `${120 + i * 70}ms` }}>
                    {w === "trust," ? <><em>trust</em>,</> : w}
                  </span>{" "}
                </Fragment>
              ))}
            </h1>
            <p className="st-lede hp-in" style={{ "--d": "650ms" }}>
              Homes, plots and commercial space from owners, agents and builders, with optional legal checks and protection.
            </p>

            <form className="hp-search hp-in" style={{ "--d": "800ms" }} onSubmit={submit} role="search" aria-label="Search properties">
              <div className="hp-search__modes" role="tablist" aria-label="What are you looking for?">
                {MODES.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    role="tab"
                    aria-selected={mode === m.key}
                    className={`hp-mode${mode === m.key ? " is-on" : ""}`}
                    onClick={() => setMode(m.key)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {mode === "sell" ? (
                <div className="hp-sell">
                  <Visual category="for-sale" seed={1} className="hp-sell__art" alt="A house with a SOLD sign in the front garden" />
                  <p><strong>List your property free.</strong> Buyers and tenants reach you through HOMLYO; your phone number stays private.</p>
                  <div className="pg-ctas">
                    <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("add-property")}>List a property</button>
                    <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("guides/selling")}>Selling guide</button>
                  </div>
                </div>
              ) : (
              <div className="hp-search__row">
                <label className="hp-search__field">
                  <MapPin size={18} aria-hidden="true" />
                  <span className="sr-only">City, locality, project or keyword</span>
                  <input
                    value={where}
                    onChange={(e) => setWhere(e.target.value)}
                    placeholder="City, locality, project or keyword"
                    maxLength={100}
                  />
                </label>
                <label className="hp-search__type">
                  <span className="sr-only">Property type</span>
                  <select value={type} onChange={(e) => setType(e.target.value)}>
                    {TYPE_OPTIONS.map((t) => (
                      <option key={t.key} value={t.key}>{t.label}</option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="st-btn st-btn--violet hp-search__go">
                  <Search size={18} aria-hidden="true" /> Search
                </button>
              </div>
              )}
              <div className="hp-search__more">
                <button type="button" className="st-link" onClick={() => navigateTo("search?view=map")}>
                  Search on the map
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" className="st-link" onClick={() => navigateTo("search")}>
                  All filters
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" className="st-link" onClick={() => navigateTo("areas")}>
                  Browse areas
                </button>
              </div>
            </form>
            {cities.length > 0 && (
              <div className="hp-cities hp-in" style={{ "--d": "900ms" }}>
                <span>Popular:</span>
                {cities.slice(0, 5).map((c) => (
                  <button key={`${c.state}-${c.name}`} type="button" onClick={() => navigateTo(`area/${citySlug(c.name)}`)}>
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="hp-hero__art">
            <div className="hp-hero__badge hp-in" style={{ "--d": "1100ms" }}>
              <span className="st-icon st-icon--verify"><BadgeCheck size={20} /></span>
              <div>
                <strong>Legally verified</strong>
                <small>Shown only after HOMLYO’s legal team approves the documents.</small>
              </div>
            </div>
          </div>
        </div>
        <div className="st-wrap hp-pillars">
          {PILLARS.map(({ key, Icon, title, text, to }, i) => (
            <button key={key} type="button" className={`hp-pillar hp-pillar--${key} hp-in`} style={{ "--d": `${1200 + i * 120}ms` }} onClick={() => navigateTo(to)}>
              <span className="hp-pillar__icon"><Icon size={18} aria-hidden="true" /></span>
              <span><strong>{title}</strong><small>{text}</small></span>
              <ArrowRight size={16} aria-hidden="true" className="hp-pillar__go" />
            </button>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------ categories */}
      <section className="st-section" aria-labelledby="hp-cats">
        <div className="st-wrap">
          <div className="st-sechead">
            <div>
              <p className="st-eyebrow">Browse</p>
              <h2 className="st-h2" id="hp-cats">Start with what you need</h2>
            </div>
            <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("search")}>
              All properties <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="hp-cats">
            {HOME_CATEGORIES.map((c, i) => {
              const [art, mood, seed] = CATEGORY_ART[c.key] || ["apartments", "golden", i + 1];
              const count = counts[c.key];
              return (
                <button
                  key={c.key}
                  type="button"
                  className={`hp-cat${i === 0 ? " hp-cat--wide" : ""}`}
                  onClick={() => navigateTo(c.to || (c.key === "new_projects" ? "projects" : `search?category=${c.key}`))}
                >
                  <Visual category={art} mood={mood} seed={seed} className="hp-cat__art" />
                  <span className="hp-cat__body">
                    <strong>{c.label}</strong>
                    <small>{c.description}</small>
                    <span className="hp-cat__count">
                      {c.to ? "List for free \u2192" : typeof count === "number"
                        ? count === 0 ? "No listings yet" : `${count} listing${count === 1 ? "" : "s"}`
                        : " "}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="st-help hp-cats__note">Category pictures are stock photos, not listings.</p>
        </div>
      </section>

      {/* ------------------------------------------------ latest listings */}
      <section className="st-section st-section--paper" aria-labelledby="hp-latest">
        <div className="st-wrap">
          <div className="st-sechead">
            <div>
              <p className="st-eyebrow">Just listed</p>
              <h2 className="st-h2" id="hp-latest">Newest on HOMLYO</h2>
              <p className="st-muted">Real listings, newest first. Open one to see photos, details and the location.</p>
            </div>
            <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("search?ordering=newest")}>
              See all <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
          {latest.status === "loading" && <CardSkeletonGrid count={4} />}
          {latest.status === "error" && (
            <p className="st-note">Listings couldn’t be loaded just now. <button type="button" className="st-link" onClick={() => navigateTo("search")}>Open search</button></p>
          )}
          {latest.status === "ready" && latest.items.length === 0 && (
            <div className="st-card hp-empty">
              <h3 className="st-h3">No listings yet</h3>
              <p className="st-muted">Be the first to list a property. It’s free, and buyers contact you through HOMLYO.</p>
              <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("add-property")}>List a property</button>
            </div>
          )}
          {latest.items.length > 0 && (
            <div className="ap-propgrid hp-grid4">
              {latest.items.map((p, i) => (
                <PropertyCard
                  key={p.id}
                  property={p}
                  onOpen={openProperty}
                  priority={i < 2}
                  onToggleCompare={onCompare}
                  compared={compareIds.has(p.id)}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ------------------------------------------------ recently viewed (this device) */}
      {recent.length > 0 && (
        <section className="st-section hp-recent" aria-labelledby="hp-recent">
          <div className="st-wrap">
            <div className="st-sechead">
              <div>
                <p className="st-eyebrow">On this device</p>
                <h2 className="st-h2" id="hp-recent">Recently viewed</h2>
              </div>
              <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("recent")}>Manage</button>
            </div>
            <div className="hp-strip">
              {recent.slice(0, 6).map((r) => (
                <button key={r.id} type="button" className="hp-strip__item" onClick={() => openProperty(r.id)}>
                  <strong>{r.title}</strong>
                  <small>{[r.locality, r.city].filter(Boolean).join(", ")}</small>
                  {r.price && <span>{inr(r.price)}</span>}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      <PopularAreas navigateTo={navigateTo} cities={cities} />

      {/* ------------------------------------------------ three services */}
      <section className="st-section" aria-labelledby="hp-services">
        <div className="st-wrap">
          <div className="st-sechead">
            <div>
              <p className="st-eyebrow">One platform</p>
              <h2 className="st-h2" id="hp-services">Three separate services, one account</h2>
              <p className="st-muted">A listing is never “verified” or “protected” just because it is on HOMLYO. Each badge means exactly one thing.</p>
            </div>
          </div>
          <div className="hp-services">
            <article className="hp-svc hp-svc--discover">
              <Visual category="apartments" seed={2} className="hp-svc__art" alt="Apartment towers" />
              <span className="st-icon"><Compass size={22} /></span>
              <h3 className="st-h3">Discover</h3>
              <p>Search by category, budget, size, amenities and map. Save properties and searches, compare up to four, and get in-app alerts when new listings match.</p>
              <ul className="st-checks">
                <li><CheckCircle2 size={16} /> Message owners without sharing your number</li>
                <li><CalendarDays size={16} /> Request a site visit; the owner confirms</li>
              </ul>
              <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("search")}>Start searching</button>
            </article>
            <article className="hp-svc hp-svc--verify">
              <Visual category="documents" seed={1} className="hp-svc__art" alt="Hands signing a document" />
              <span className="st-icon st-icon--verify"><BadgeCheck size={22} /></span>
              <h3 className="st-h3">Verify</h3>
              <p>Owners can ask HOMLYO’s legal team to review ownership, address and identity documents. Progress is tracked step by step; the badge appears only after approval.</p>
              <ul className="st-checks">
                <li><UserCheck size={16} /> Agents and builders can get a verified profile</li>
                <li><Flag size={16} /> Anyone signed in can report a suspicious listing</li>
              </ul>
              <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("verify")}>How verification works</button>
            </article>
            <article className="hp-svc hp-svc--secure">
              <Visual category="keys" seed={1} className="hp-svc__art" alt="A key in a front-door lock" />
              <span className="st-icon st-icon--secure"><ShieldCheck size={22} /></span>
              <h3 className="st-h3">Secure</h3>
              <p>Protection plans for properties you own, with scheduled inspections and visit reports from HOMLYO’s security team.</p>
              <ul className="st-checks">
                <li><FileSearch size={16} /> Compare plans before you choose</li>
                <li><PhoneCall size={16} /> Ask for a callback if you have questions</li>
              </ul>
              <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("secure")}>Explore protection</button>
            </article>
          </div>
        </div>
      </section>

      <WhySection navigateTo={navigateTo} compact />

      {/* ------------------------------------------------ verification steps */}
      <section className="st-section hp-verifyband" aria-labelledby="hp-steps">
        <div className="st-wrap hp-steps">
          <div>
            <p className="st-eyebrow" style={{ color: "var(--hm-verify-text)" }}>Property Verification</p>
            <h2 className="st-h2" id="hp-steps">Five steps, tracked in your dashboard</h2>
            <p className="st-lede">The legal team works from the documents the owner uploads. If something is missing you’ll see exactly what, and can upload a correction.</p>
            <button type="button" className="st-btn st-btn--neem" onClick={() => navigateTo("verify")}>Read the full process</button>
          </div>
          <ol className="hp-steps__list">
            {[
              ["Verification requested", "The owner opts in and uploads ownership and address documents."],
              ["Documents received", "HOMLYO confirms every required document is present."],
              ["Under review by the legal team", "Documents are checked for consistency and completeness."],
              ["Finalizing legal review", "Any correction requested is shown with the reason."],
              ["Legal verification completed", "Approved listings get the “Legally verified” badge."],
            ].map(([t, d], i) => (
              <li key={t}>
                <span className="hp-steps__n">{i + 1}</span>
                <div><strong>{t}</strong><p>{d}</p></div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------ tools */}
      <section className="st-section st-section--sand" aria-labelledby="hp-tools">
        <div className="st-wrap hp-tools">
          <MiniRate navigateTo={navigateTo} />
          <div>
            <p className="st-eyebrow">Tools</p>
            <h2 className="st-h2" id="hp-tools">Plan with real numbers</h2>
            <p className="st-muted">Every calculator runs in your browser. Nothing you type is stored or sent anywhere.</p>
            <div className="st-grid st-grid--2 hp-tools__links">
              {[
                ["tools/rental-yield", "Rental yield", Percent],
                ["tools/stamp-duty", "Stamp duty & registration", FileSearch],
                ["tools/area", "Area converter", Ruler],
                ["tools/price", "Price per sq.ft", Building2],
              ].map(([to, label, Icon]) => (
                <button key={to} type="button" className="st-card-link hp-toollink" onClick={() => navigateTo(to)}>
                  <Icon size={18} aria-hidden="true" /> <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ guides */}
      <section className="st-section" aria-labelledby="hp-guides">
        <div className="st-wrap">
          <div className="st-sechead">
            <div>
              <p className="st-eyebrow">Guides</p>
              <h2 className="st-h2" id="hp-guides">Know the process before you start</h2>
            </div>
            <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("guides")}>All guides</button>
          </div>
          <div className="st-grid st-grid--3">
            {GUIDES.slice(0, 3).map((g) => (
              <button key={g.slug} type="button" className="st-card-link hp-guide" onClick={() => navigateTo(`guides/${g.slug}`)}>
                <Visual category={g.art[0]} mood={g.art[1]} seed={g.art[2]} className="hp-guide__art" />
                <span className="st-pill">{g.audience}</span>
                <strong className="st-h3">{g.title}</strong>
                <p>{g.summary}</p>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ for professionals */}
      <section className="st-section st-section--paper" aria-labelledby="hp-pros">
        <div className="st-wrap hp-pros">
          <div>
            <p className="st-eyebrow">Owners, agents & builders</p>
            <h2 className="st-h2" id="hp-pros">List once. Get enquiries, not spam calls.</h2>
            <p className="st-muted">Buyers message you through HOMLYO and request site visits that you confirm. Agents and builders can apply for a verified profile: HOMLYO checks the RERA registration and company documents before the badge appears.</p>
            <div className="hp-pros__ctas">
              <button type="button" className="st-btn st-btn--ink" onClick={() => navigateTo("add-property")}>List a property</button>
              <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("professional")}>
                <Briefcase size={16} aria-hidden="true" /> Agent / builder profile
              </button>
            </div>
          </div>
          <div className="hp-pros__list">
            {[
              [MessagesSquare, "Enquiries inbox", "Every buyer message is stored, so nothing gets lost in a call log."],
              [CalendarDays, "Site visits you control", "Confirm, decline or complete visit requests with one click."],
              [BadgeCheck, "Optional verification", "Ask for a legal check when you’re ready; the listing stays live."],
            ].map(([Icon, t, d]) => (
              <div key={t} className="hp-pros__item">
                <span className="st-icon st-icon--ink"><Icon size={18} /></span>
                <div><strong>{t}</strong><p>{d}</p></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <EnquirySection />

      {toast && <div className="st-toast" role="status">{toast}</div>}
    </SiteLayout>
  );
}

/** Quick price-per-sq.ft check: is an asking price high for its size? */
function MiniRate({ navigateTo }) {
  const [price, setPrice] = useState(7500000);
  const [area, setArea] = useState(1100);
  const r = pricePerArea({ price, area });
  return (
    <div className="st-card hp-emi">
      <p className="st-eyebrow">Quick check</p>
      <label className="hp-emi__row">
        <span>Asking price <strong>{inr(price)}</strong></span>
        <input type="range" min={500000} max={50000000} step={100000} value={price}
          onChange={(e) => setPrice(Number(e.target.value))} />
      </label>
      <label className="hp-emi__row">
        <span>Area <strong>{area.toLocaleString("en-IN")} sq.ft</strong></span>
        <input type="range" min={200} max={6000} step={25} value={area}
          onChange={(e) => setArea(Number(e.target.value))} />
      </label>
      <div className="hp-emi__out" aria-live="polite">
        <span>Price per sq.ft</span>
        <strong>{r ? inr(r.rate) : "\u2014"}</strong>
        <small>Compare it with the area page for the same locality.</small>
      </div>
      <div className="hp-emi__links">
        <button type="button" className="st-link" onClick={() => navigateTo("tools/price")}>Full calculator &rarr;</button>
        <button type="button" className="st-link" onClick={() => navigateTo("areas")}>Asking prices by area &rarr;</button>
      </div>
    </div>
  );
}

/** The cities with the most live listings (hidden until there are any). */
const citySlug = (v) => v.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function PopularAreas({ navigateTo, cities }) {
  if (cities.length === 0) return null;
  const slug = citySlug;
  return (
    <section className="st-section hp-areas" aria-labelledby="hp-areas">
      <div className="st-wrap">
        <div className="st-sechead">
          <div>
            <p className="st-eyebrow">Explore by area</p>
            <h2 className="st-h2" id="hp-areas">Where people are listing</h2>
            <p className="st-muted">Cities with the most live listings right now, with asking prices from real listings.</p>
          </div>
          <button type="button" className="st-btn st-btn--ghost" onClick={() => navigateTo("areas")}>All areas</button>
        </div>
        <div className="hp-areas__grid">
          {cities.map((c) => (
            <button key={`${c.state}-${c.name}`} type="button" className="hp-area" onClick={() => navigateTo(`area/${slug(c.name)}`)}>
              <MapPin size={18} aria-hidden="true" />
              <span><strong>{c.name}</strong><small>{c.state}</small></span>
              <em>{c.count} listing{c.count === 1 ? "" : "s"}</em>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
