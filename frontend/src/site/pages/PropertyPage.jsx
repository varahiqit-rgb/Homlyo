import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeCheck, Bookmark, BookmarkCheck, Briefcase, CalendarDays, Check, Clock3, ExternalLink, Flag,
  GitCompareArrows, Headphones, MapPin, MessageSquare, PhoneCall, Share2, ShieldCheck, Video, X,
} from "lucide-react";

import { useAuth } from "../../auth/AuthContext";
import { contactPropertyOwner, getProperties, getPropertyDetails } from "../../api/propertyApi";
import { openChat } from "../../api/chatApi";
import { reportListing, requestSiteVisit } from "../../api/platformApi";
import { factRows } from "../../components/pages/PropertyDetails/factRows";
import { Amenities, FloorPlans, PropertyGallery } from "../../components/pages/PropertyDetails/PropertyFacts";
import PerSqft, { PerSqftExplainer } from "../../components/ui/PerSqft";
import { propertyTypeLabel } from "../../constants/finder";
import useSavedProperties from "../../hooks/useSavedProperties";
import { formatDate } from "../../utils/format";
import { formatPricePerSqft } from "../../utils/pricePerSqft";
import { COMPARE_KEY, pushRecent, toggleCompare, useLocalList } from "../../utils/localLists";
import SiteLayout from "../SiteLayout";
import OsmMap from "../map/OsmMap";
import { osmLink } from "../map/geo";
import { videoEmbed } from "../media/video";
import useGate from "../useGate";
import { inr, inrWords } from "../tools/calc";
import "../../components/pages/PropertyDetails/PropertyDetails.css";
import "./pages.css";
import { displayLabel } from "../../utils/displayLabel";

const PURPOSE = { sale: "For sale", rent: "For rent", lease: "For lease", use: "Personal use" };
const REPORT_REASONS = [
  ["fraud", "Suspected fraud or scam"],
  ["not_available", "Property no longer available"],
  ["wrong_details", "Wrong price, photos or details"],
  ["duplicate", "Duplicate listing"],
  ["not_owner", "Lister does not own or represent this property"],
  ["inappropriate", "Inappropriate content"],
  ["other", "Other"],
];
const SLOTS = [["morning", "Morning (9 am – 12 pm)"], ["afternoon", "Afternoon (12 – 4 pm)"], ["evening", "Evening (4 – 7 pm)"]];

const errorText = (err, fallback) => {
  const d = err?.data?.errors || err?.data || {};
  const first = d && typeof d === "object" ? Object.values(d).flat()[0] : "";
  return (typeof first === "string" && first) || err?.message || fallback;
};

/**
 * Public, shareable property page (/property/<id>). Anyone can view it;
 * messaging the owner, visit requests, saving and reporting need an
 * account. The owner's identity and contact details are never shown.
 */
export default function PropertyPage({ navigateTo, id }) {
  const { isAuthenticated } = useAuth();
  const [state, setState] = useState({ status: "loading", p: null, error: "" });
  const saved = useSavedProperties({ enabled: isAuthenticated });
  const compareList = useLocalList(COMPARE_KEY);
  const [dialog, setDialog] = useState(null); // "contact" | "visit" | "report"
  const [toast, setToast] = useState("");
  const [requireAuth, modal] = useGate(navigateTo, {
    message: "Sign in or create a free account to contact the owner, request a visit or save this property.",
  });

  const load = useCallback(async () => {
    setState({ status: "loading", p: null, error: "" });
    try {
      const p = await getPropertyDetails(id);
      setState({ status: "ready", p, error: "" });
      pushRecent(p);
      document.title = `${p.title} · HOMLYO`;
    } catch (err) {
      setState({ status: "error", p: null, error: err?.status === 404 ? "notfound" : err?.message || "Couldn’t load this property." });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(""), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const p = state.p;
  const facts = useMemo(() => (p ? factRows(p) : []), [p]);
  const hasPin = p && p.latitude !== null && p.latitude !== undefined && p.longitude !== null && p.longitude !== undefined;
  const isCompared = p && compareList.some((c) => c.id === p.id);
  const isSaved = p && saved.isSaved(p.id);
  const gated = (fn) => requireAuth(fn, `property/${id}`);
  useStructuredData(p);

  const share = async () => {
    const url = `${window.location.origin}/property/${id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: p.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setToast("Link copied");
    } catch {
      setToast(url);
    }
  };

  if (state.status !== "ready") {
    return (
      <SiteLayout navigateTo={navigateTo}>
        <section className="st-section">
          <div className="st-wrap">
            {state.status === "loading" ? (
              <div className="pp-skeleton" aria-busy="true"><span className="sr-only">Loading property…</span></div>
            ) : (
              <div className="st-card pp-missing">
                <h1 className="st-h2">{state.error === "notfound" ? "This property isn’t available" : "Something went wrong"}</h1>
                <p className="st-muted">{state.error === "notfound" ? "It may have been removed by the lister." : state.error}</p>
                <div className="pg-ctas">
                  {state.error !== "notfound" && <button type="button" className="st-btn st-btn--ghost" onClick={load}>Try again</button>}
                  <button type="button" className="st-btn st-btn--violet" onClick={() => navigateTo("search")}>Search properties</button>
                </div>
              </div>
            )}
          </div>
        </section>
      </SiteLayout>
    );
  }

  const where = [p.locality, p.city, p.state].filter(Boolean).join(", ") + (p.pincode ? ` ${p.pincode}` : "");
  const verified = p.is_verified || p.verification_status === "approved";
  const inProgress = !verified && ["pending", "in_review"].includes(p.verification_status);
  const pro = p.verified_professional;
  const available = p.status === "available";

  return (
    <SiteLayout navigateTo={navigateTo} active={p.purpose === "rent" || p.purpose === "lease" ? "rent" : "buy"}>
      <section className="pp">
        <div className="st-wrap">
          <nav aria-label="Breadcrumb" className="st-crumbs">
            <ol>
              <li><button type="button" onClick={() => navigateTo("home")}>Home</button></li>
              <li><button type="button" onClick={() => navigateTo(`search?category=${p.purpose === "sale" ? "buy" : p.purpose}`)}>{PURPOSE[p.purpose] || "Properties"}</button></li>
              {p.city && <li><button type="button" onClick={() => navigateTo(`search?q=${encodeURIComponent(p.city)}`)}>{p.city}</button></li>}
              <li><span aria-current="page">{p.title}</span></li>
            </ol>
          </nav>

          {p.moderation_hold && (
            <div className="pp-hold" role="status">
              <strong>This listing is on hold.</strong> It’s hidden from search and from other members while HOMLYO reviews it.
              {p.moderation_note && <> Reviewer’s note: “{p.moderation_note}”</>} Edit the listing to fix it, or ask in live chat.
            </div>
          )}
          <header className="pp-head">
            <div>
              <div className="pp-badges">
                <span className="st-pill st-pill--discover">{displayLabel(p.purpose_display) || PURPOSE[p.purpose]}</span>
                <span className="st-pill">{propertyTypeLabel(p.property_type) || displayLabel(p.property_type_display)}</span>
                {verified && <span className="st-pill st-pill--verify"><BadgeCheck size={13} /> Legally verified</span>}
                {inProgress && <span className="st-pill st-pill--warn"><Clock3 size={13} /> Verification in progress</span>}
                {pro && <span className="st-pill st-pill--verify"><Briefcase size={13} /> Verified {pro.kind === "builder" ? "builder" : "agent"}</span>}
                {p.is_protected && <span className="st-pill st-pill--secure"><ShieldCheck size={13} /> Protection active</span>}
                {!available && <span className="st-pill st-pill--warn">{p.status === "sold" ? "Sold" : "Rented out"}</span>}
              </div>
              <h1 className="pp-title">{p.title}</h1>
              <p className="pp-where"><MapPin size={16} aria-hidden="true" /> {where || p.location}</p>
            </div>
            <div className="pp-price">
              <strong>{inrWords(p.price)}</strong>
              <span>{p.purpose === "rent" || p.purpose === "lease" ? "per month" : inr(p.price)}</span>
              <PerSqft property={p} variant="large" />
              {p.price_negotiable && <small>Negotiable</small>}
            </div>
          </header>

          <div className="pp-actions">
            {!p.is_owner && (
              <button type="button" className={`st-btn st-btn--ghost st-btn--sm${isSaved ? " is-on" : ""}`}
                aria-pressed={Boolean(isSaved)} disabled={saved.busyId === p.id}
                onClick={() => gated(() => saved.toggle(p))}>
                {isSaved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />} {isSaved ? "Saved" : "Save"}
              </button>
            )}
            <button type="button" className="st-btn st-btn--ghost st-btn--sm" aria-pressed={Boolean(isCompared)}
              onClick={() => { const r = toggleCompare(p); setToast(r.ok ? (r.added ? "Added to compare" : "Removed from compare") : r.reason); }}>
              <GitCompareArrows size={15} /> {isCompared ? "In compare" : "Compare"}
            </button>
            <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={share}><Share2 size={15} /> Share</button>
            {!p.is_owner && (
              <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={() => gated(() => setDialog("report"))}>
                <Flag size={15} /> Report
              </button>
            )}
          </div>

          <div className="pp-grid">
            <div className="pp-main">
              <PropertyGallery property={p} />

              <section className="pp-section" aria-labelledby="pp-key">
                <h2 id="pp-key">Key facts</h2>
                <dl className="pp-facts">
                  {p.bedrooms ? <div><dt>Bedrooms</dt><dd>{p.bedrooms}</dd></div> : null}
                  {p.bathrooms ? <div><dt>Bathrooms</dt><dd>{p.bathrooms}</dd></div> : null}
                  {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                  <div><dt>Listed on</dt><dd>{formatDate(p.created_at)}</dd></div>
                </dl>
              </section>

              {formatPricePerSqft(p) && (
                <section className="pp-section" aria-labelledby="pp-psf">
                  <h2 id="pp-psf">Price per sq.ft</h2>
                  <PerSqftExplainer property={p} onAreaClick={p.city ? () => navigateTo(`area/${[p.city, p.locality].filter(Boolean)
                    .map((v) => v.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).join("_")}`) : undefined} />
                </section>
              )}

              {p.description && (
                <section className="pp-section" aria-labelledby="pp-about">
                  <h2 id="pp-about">About this property</h2>
                  <p className="pp-desc">{p.description}</p>
                </section>
              )}

              {((p.amenities || []).length > 0 || p.nearby_facilities) && (
                <section className="pp-section" aria-labelledby="pp-amen">
                  <h2 id="pp-amen">Amenities & nearby</h2>
                  <Amenities property={p} />
                </section>
              )}

              {(p.gallery || []).some((g) => g.kind === "floor_plan") && (
                <section className="pp-section" aria-labelledby="pp-fp">
                  <h2 id="pp-fp">Floor plans</h2>
                  <FloorPlans property={p} />
                </section>
              )}

              {p.video_url && (
                <section className="pp-section" aria-labelledby="pp-video">
                  <h2 id="pp-video">Video tour</h2>
                  <VideoTour url={p.video_url} title={p.title} />
                </section>
              )}

              <section className="pp-section" aria-labelledby="pp-loc">
                <h2 id="pp-loc">Location</h2>
                <p className="st-muted">
                  {[p.location, where].filter(Boolean).join(" · ")}
                  {p.city && (
                    <>
                      {" · "}
                      <button type="button" className="st-link" onClick={() => navigateTo(`area/${[p.city, p.locality].filter(Boolean)
                        .map((v) => v.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).join("_")}`)}>
                        About {p.locality || p.city}
                      </button>
                    </>
                  )}
                </p>
                {hasPin ? (
                  <>
                    <OsmMap height={340} label={`Map showing ${p.title}`}
                      points={[{ id: p.id, lat: Number(p.latitude), lng: Number(p.longitude), short: "", label: p.title }]} />
                    <p className="st-help">
                      Map position set by the lister.{" "}
                      <a href={osmLink(p.latitude, p.longitude)} target="_blank" rel="noopener noreferrer">
                        See schools, hospitals and transport nearby on OpenStreetMap
                      </a>.
                    </p>
                  </>
                ) : (
                  <p className="st-note">The lister hasn’t added a map position. Ask for the exact location in your message.</p>
                )}
              </section>

              <SimilarProperties p={p} navigateTo={navigateTo} />
            </div>

            <aside className="pp-side">
              <div className="st-card pp-contact">
                {p.is_owner ? (
                  <>
                    <h2 className="st-h3">This is your listing</h2>
                    <p className="st-muted st-small">Manage photos, details, enquiries, visits and verification from your dashboard.</p>
                    <button type="button" className="st-btn st-btn--ink st-btn--block" onClick={() => navigateTo("my-properties")}>My properties</button>
                    <button type="button" className="st-btn st-btn--ghost st-btn--block" onClick={() => navigateTo("enquiries")}>Enquiries & visits</button>
                    {!verified && !inProgress && (
                      <button type="button" className="st-btn st-btn--neem st-btn--block" onClick={() => navigateTo("verification")}>
                        <BadgeCheck size={16} /> Request verification
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <h2 className="st-h3">Interested?</h2>
                    <p className="st-muted st-small">
                      Your message goes to the {p.listed_by === "agent" ? "agent" : p.listed_by === "builder" ? "builder" : "owner"} through HOMLYO.
                      Neither side’s phone number or e-mail is shared.
                    </p>
                    <button type="button" className="st-btn st-btn--violet st-btn--block" disabled={!available}
                      onClick={() => gated(() => setDialog("contact"))}>
                      <MessageSquare size={16} /> Message the {p.listed_by === "builder" ? "builder" : p.listed_by === "agent" ? "agent" : "owner"}
                    </button>
                    <button type="button" className="st-btn st-btn--ghost st-btn--block" disabled={!available}
                      onClick={() => gated(() => openChat({ property: { id: p.id, title: p.title }, withLister: true }))}>
                      <Headphones size={16} /> Live chat &amp; voice call
                    </button>
                    <button type="button" className="st-btn st-btn--ghost st-btn--block" disabled={!available}
                      onClick={() => gated(() => setDialog("visit"))}>
                      <CalendarDays size={16} /> Request a site visit
                    </button>
                    <button type="button" className="st-btn st-btn--ghost st-btn--block" onClick={() => navigateTo("support")}>
                      <PhoneCall size={16} /> Callback from HOMLYO
                    </button>
                    {!available && <p className="st-help">This property is marked {p.status}; new requests are closed.</p>}
                    {!verified && !inProgress && (
                      <p className="st-help pp-vhint">
                        <BadgeCheck size={14} aria-hidden="true" /> Not legally verified yet. You can ask the{" "}
                        {p.listed_by === "builder" ? "builder" : p.listed_by === "agent" ? "agent" : "owner"} in your message to request
                        verification.{" "}
                        <button type="button" className="st-link" onClick={() => navigateTo("verify")}>How it helps buyers</button>
                      </p>
                    )}
                  </>
                )}
              </div>


              <div className="st-card st-card--flat pp-trust">
                <h2 className="st-h3">What the badges mean</h2>
                <ul className="st-checks">
                  <li><Check size={15} /> <span><strong>Legally verified</strong>: HOMLYO’s legal team approved the documents the owner uploaded.</span></li>
                  <li><Check size={15} /> <span><strong>Verified agent / builder</strong>: HOMLYO checked the lister’s registration documents.</span></li>
                  <li><Check size={15} /> <span>No badge means not checked by HOMLYO. Always do your own due diligence.</span></li>
                </ul>
                <button type="button" className="st-link" onClick={() => navigateTo("guides/safety")}>Stay safe when buying or renting →</button>
              </div>
            </aside>
          </div>
        </div>
      </section>

      {!p.is_owner && available && (
        <div className="pp-mbar" role="region" aria-label="Contact">
          <span className="pp-mbar__price">{inrWords(p.price)}{p.purpose !== "sale" ? " / month" : ""}</span>
          <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={() => gated(() => setDialog("visit"))}>
            <CalendarDays size={15} aria-hidden="true" /> Visit
          </button>
          <button type="button" className="st-btn st-btn--violet st-btn--sm" onClick={() => gated(() => setDialog("contact"))}>
            <MessageSquare size={15} aria-hidden="true" /> Message
          </button>
        </div>
      )}

      {dialog === "contact" && <ContactDialog p={p} onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); setToast(m); }} />}
      {dialog === "visit" && <VisitDialog p={p} onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); setToast(m); }} />}
      {dialog === "report" && <ReportDialog p={p} onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); setToast(m); }} />}
      {toast && <div className="st-toast" role="status">{toast}</div>}
      {modal}
    </SiteLayout>
  );
}

function Dialog({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="st-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="st-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="st-modal__head">
          <h2>{title}</h2>
          <button type="button" className="st-iconbtn" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ContactDialog({ p, onClose, onDone }) {
  const [msg, setMsg] = useState(`Hello, I’m interested in “${p.title}”. Is it still available?`);
  const [s, setS] = useState({ busy: false, error: "" });
  const send = async (e) => {
    e.preventDefault();
    setS({ busy: true, error: "" });
    try {
      await contactPropertyOwner(p.id, msg.trim());
      onDone("Message sent. The lister has been notified; you can find it under Enquiries → Sent.");
    } catch (err) {
      setS({ busy: false, error: errorText(err, "Couldn’t send your message.") });
    }
  };
  return (
    <Dialog title="Message about this property" onClose={onClose}>
      <form className="st-form" onSubmit={send}>
        <div className="st-field">
          <label htmlFor="pp-msg">Your message</label>
          <textarea id="pp-msg" className="st-textarea" rows={5} maxLength={2000} value={msg} onChange={(e) => setMsg(e.target.value)} autoFocus />
          <span className="st-help">Don’t include phone numbers, bank details or OTPs.</span>
        </div>
        {s.error && <p className="st-error" role="alert">{s.error}</p>}
        <button type="submit" className="st-btn st-btn--violet" disabled={s.busy || msg.trim().length < 5}>{s.busy ? "Sending…" : "Send message"}</button>
      </form>
    </Dialog>
  );
}

function VisitDialog({ p, onClose, onDone }) {
  const today = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const next = new Date(today);
  next.setDate(today.getDate() + 1);
  const max = new Date(today);
  max.setDate(today.getDate() + 60);
  const [f, setF] = useState({ preferred_date: iso(next), preferred_slot: "morning", note: "" });
  const [s, setS] = useState({ busy: false, error: "" });
  const send = async (e) => {
    e.preventDefault();
    setS({ busy: true, error: "" });
    try {
      await requestSiteVisit(p.id, f);
      onDone("Visit requested. You’ll be notified when the owner confirms.");
    } catch (err) {
      setS({ busy: false, error: errorText(err, "Couldn’t request the visit.") });
    }
  };
  return (
    <Dialog title="Request a site visit" onClose={onClose}>
      <p className="st-muted st-small">Choose a day and a time of day. Nothing is booked until the owner confirms; you’ll get a notification either way.</p>
      <form className="st-form" onSubmit={send}>
        <div className="st-form-row">
          <div className="st-field">
            <label htmlFor="sv-date">Day</label>
            <input id="sv-date" type="date" className="st-input" min={iso(today)} max={iso(max)}
              value={f.preferred_date} onChange={(e) => setF({ ...f, preferred_date: e.target.value })} />
          </div>
          <div className="st-field">
            <label htmlFor="sv-slot">Time</label>
            <select id="sv-slot" className="st-select" value={f.preferred_slot} onChange={(e) => setF({ ...f, preferred_slot: e.target.value })}>
              {SLOTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
        </div>
        <div className="st-field">
          <label htmlFor="sv-note">Note for the owner (optional)</label>
          <textarea id="sv-note" className="st-textarea" maxLength={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </div>
        {s.error && <p className="st-error" role="alert">{s.error}</p>}
        <button type="submit" className="st-btn st-btn--violet" disabled={s.busy}>{s.busy ? "Sending…" : "Request visit"}</button>
      </form>
    </Dialog>
  );
}

function ReportDialog({ p, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [s, setS] = useState({ busy: false, error: "" });
  const send = async (e) => {
    e.preventDefault();
    setS({ busy: true, error: "" });
    try {
      await reportListing(p.id, { reason, details });
      onDone("Thanks. HOMLYO admins will review this listing.");
    } catch (err) {
      setS({ busy: false, error: errorText(err, "Couldn’t send the report.") });
    }
  };
  return (
    <Dialog title="Report this listing" onClose={onClose}>
      <p className="st-muted st-small">Reports go to HOMLYO admins only. The lister is not told who reported them.</p>
      <form className="st-form" onSubmit={send}>
        <fieldset className="pp-reasons">
          <legend className="st-label">What’s wrong?</legend>
          {REPORT_REASONS.map(([k, l]) => (
            <label key={k}><input type="radio" name="reason" value={k} checked={reason === k} onChange={() => setReason(k)} /> {l}</label>
          ))}
        </fieldset>
        <div className="st-field">
          <label htmlFor="rp-details">Details {reason === "other" ? "" : "(optional)"}</label>
          <textarea id="rp-details" className="st-textarea" maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} />
        </div>
        {s.error && <p className="st-error" role="alert">{s.error}</p>}
        <button type="submit" className="st-btn st-btn--ink" disabled={s.busy || !reason || (reason === "other" && !details.trim())}>
          {s.busy ? "Sending…" : "Send report"}
        </button>
      </form>
    </Dialog>
  );
}

/** Up to four other listings in the same city with the same type and purpose. */
function SimilarProperties({ p, navigateTo }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    let off = false;
    const q = new URLSearchParams({ city: p.city, property_type: p.property_type, purpose: p.purpose, page_size: "6", ordering: "newest" });
    getProperties(q.toString())
      .then((d) => !off && setItems((Array.isArray(d) ? d : d?.results || []).filter((x) => x.id !== p.id).slice(0, 4)))
      .catch(() => !off && setItems([]));
    return () => {
      off = true;
    };
  }, [p.id, p.city, p.property_type, p.purpose]);
  if (!items || items.length === 0) return null;
  return (
    <section className="pp-section" aria-labelledby="pp-similar">
      <h2 id="pp-similar">Similar in {p.city}</h2>
      <ul className="pp-similar">
        {items.map((x) => (
          <li key={x.id}>
            <button type="button" onClick={() => navigateTo(`property/${x.id}`)}>
              <strong>{x.title}</strong>
              <span>{[x.locality, x.city].filter(Boolean).join(", ")}{x.bedrooms ? ` · ${x.bedrooms} bed` : ""}{Number(x.area) > 0 ? ` · ${Number(x.area).toLocaleString("en-IN")} sq.ft` : ""}</span>
              <em>{inrWords(x.price)}{x.purpose === "rent" || x.purpose === "lease" ? " / month" : ""}</em>
              {formatPricePerSqft(x) && <small className="pp-similar__psf">{formatPricePerSqft(x)}</small>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Click-to-play video: nothing loads from YouTube / Vimeo until the visitor
 * asks, and the embed uses their no-tracking players. Other hosts keep the
 * outbound link.
 */
export function VideoTour({ url, title }) {
  const [play, setPlay] = useState(false);
  const embed = videoEmbed(url);
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    host = "";
  }
  if (!embed) {
    return (
      <a className="pp-video" href={url} target="_blank" rel="noopener noreferrer nofollow">
        <Video size={20} aria-hidden="true" /> Watch the video tour <ExternalLink size={14} aria-hidden="true" />
        <small>Opens {host} in a new tab. Added by the lister.</small>
      </a>
    );
  }
  if (!play) {
    return (
      <button type="button" className="pp-vposter" onClick={() => setPlay(true)}>
        <span className="pp-vposter__play" aria-hidden="true"><Video size={26} /></span>
        <span><strong>Play the video tour</strong><small>Loads the {embed.provider} player. Added by the lister.</small></span>
      </button>
    );
  }
  return (
    <div className="pp-vframe">
      <iframe src={embed.src} title={`Video tour: ${title}`} loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
    </div>
  );
}

/** schema.org RealEstateListing for search engines (no owner details). */
function useStructuredData(p) {
  useEffect(() => {
    if (!p) return undefined;
    const data = {
      "@context": "https://schema.org",
      "@type": "RealEstateListing",
      name: p.title,
      url: `${window.location.origin}/property/${p.id}`,
      datePosted: p.created_at,
      description: (p.description || "").slice(0, 300),
      ...(p.image ? { image: p.image } : {}),
      offers: {
        "@type": "Offer",
        price: String(p.price),
        priceCurrency: "INR",
        availability: p.status === "available" ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
      },
      address: {
        "@type": "PostalAddress",
        addressLocality: [p.locality, p.city].filter(Boolean).join(", "),
        addressRegion: p.state || undefined,
        postalCode: p.pincode || undefined,
        addressCountry: "IN",
      },
    };
    const el = document.createElement("script");
    el.type = "application/ld+json";
    el.dataset.homlyo = "listing";
    // JSON.stringify output; "<" escaped so text can't close the script tag.
    el.textContent = JSON.stringify(data).replace(/</g, "\\u003c");
    document.head.appendChild(el);
    return () => el.remove();
  }, [p]);
}
