import { useEffect, useState } from "react";

import { useScrollReveal } from "../../hooks/useScrollReveal";
import { getPropertyPreviews } from "../../api/propertyApi";
import { MapPin } from "lucide-react";
import { IconHouse, IconArrowRight, IconCheckCircle } from "./icons";
import { PROPERTY_SEARCH, LISTING_BADGES } from "../../constants/serviceNames";
import { formatINR, mediaUrl } from "../../utils/format";
import PropertyImage from "../ui/PropertyImage";
import { displayLabel } from "../../utils/displayLabel";

const inr = formatINR;


/**
 * Real, live marketplace previews (shown as Property Finder) on the Home Page - never
 * hardcoded data. Uses the public GET /api/properties/properties/preview/
 * endpoint (no auth, no owner identity, no contact info). Clicking a card's
 * protected action (View Details / Contact Owner) is gated by `requireAuth`.
 */
export default function MarketplacePreviewSection({ navigateTo, requireAuth }) {
  const ref = useScrollReveal();
  const [properties, setProperties] = useState([]);
  const [status, setStatus] = useState("loading"); // loading | ready | error | empty

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await getPropertyPreviews();
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setProperties(list);
        setStatus(list.length ? "ready" : "empty");
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (status === "error") return null;

  return (
    <section id="marketplace" className="hm-section hm-band--paper hm-marketplace" ref={ref}>
      <div className="hm-container">
        <div className="hm-section-head hm-section-head--left hm-reveal">
          <span className="hm-eyebrow hm-eyebrow--discover">{PROPERTY_SEARCH} · Recently listed</span>
          <h2>
            Fresh on <em>HOMLYO</em>
          </h2>
          <p>
            A listing does not automatically mean legal verification or
            property protection has been completed.
          </p>
        </div>

        {status === "loading" && (
          <div className="hm-grid-3">
            {[0, 1, 2].map((i) => (
              <div className="hm-preview hm-preview--skel" key={i} aria-hidden="true">
                <div className="hm-preview__media ap-skel" />
                <div className="hm-preview__body">
                  <div className="ap-skel" style={{ height: 18, width: "50%" }} />
                  <div className="ap-skel" style={{ height: 12, marginTop: 10 }} />
                  <div className="ap-skel" style={{ height: 12, width: "70%", marginTop: 8 }} />
                </div>
              </div>
            ))}
          </div>
        )}

        {status === "empty" && (
          <div className="hm-preview-empty hm-reveal">
            <IconHouse width={30} height={30} />
            <p>No properties have been listed yet. Be the first to post one.</p>
          </div>
        )}

        {status === "ready" && (
          <div className="hm-grid-3">
            {properties.map((p, i) => (
              <article className={`hm-preview hm-reveal hm-reveal-${(i % 3) + 1}`} key={p.id}>
                <div className="hm-preview__media">
                  {mediaUrl(p.image) ? (
                    <PropertyImage property={p} />
                  ) : (
                    <div className="hm-preview__ph"><IconHouse width={32} height={32} /></div>
                  )}
                  <div className="hm-preview__badges">
                    <span className="hm-badge hm-badge--listed">
                      <IconCheckCircle width={12} height={12} /> {LISTING_BADGES.LISTED}
                    </span>
                    <span className={`hm-badge ${p.is_legally_verified ? "hm-badge--verified" : "hm-badge--pending"}`}>
                      {p.is_legally_verified ? LISTING_BADGES.LEGALLY_VERIFIED : LISTING_BADGES.VERIFICATION_PENDING}
                    </span>
                    {p.is_protection_active && (
                      <span className="hm-badge hm-badge--protected">{LISTING_BADGES.PROTECTION_ACTIVE}</span>
                    )}
                  </div>
                </div>
                <div className="hm-preview__body">
                  <span className="hm-preview__price">{inr(p.price)}</span>
                  <h3>{p.title}</h3>
                  <span className="hm-preview__loc">
                    <MapPin size={14} aria-hidden="true" />
                    {p.city ? `${p.city}${p.state ? ", " + p.state : ""}` : p.location || "—"}
                    {displayLabel(p.purpose_display) ? ` · ${displayLabel(p.purpose_display)}` : ""}
                  </span>
                  <button
                    type="button"
                    className="hm-btn hm-btn--ghost hm-btn--block"
                    onClick={() => requireAuth(() => navigateTo("property-details", p.id), "property-details", p.id)}
                  >
                    View details <IconArrowRight width={15} height={15} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
