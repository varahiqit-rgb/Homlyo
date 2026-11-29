import { memo } from "react";
import { MapPin, ShieldCheck, BadgeCheck, Clock3, Bookmark, BookmarkCheck } from "lucide-react";

import { LISTING_BADGES } from "../../constants/serviceNames";
import Price from "./Price";
import PropertyImage from "./PropertyImage";
import "./PropertyCard.css";

const PURPOSE_LABEL = { sale: "For Sale", rent: "For Rent", use: "In Use" };

/**
 * Shared property card for every discovery surface (Properties browser,
 * dashboard, saved list).
 *
 * Every listed property shows "Listed" plus its own independent
 * verification and protection badges - Property Marketplace listing never
 * implies Property Verification or Property Protection. Trust rules,
 * enforced by only trusting server fields:
 *  - "Legally Verified" shows only when `property.is_verified` is true,
 *    otherwise "Verification Pending".
 *  - "Protection Active" shows only when the backend flags
 *    `property.is_protected` (an *active* protection order) - never
 *    inferred client-side.
 */
function PropertyCard({
  property: p,
  onOpen,
  onToggleSave,
  saved = false,
  saveBusy = false,
  showOwnerTag = false,
  isOwner = false,
  priority = false,
}) {
  const purpose = (p.purpose || "").toLowerCase();
  const loc = p.city
    ? [p.locality, p.city, p.state].filter(Boolean).join(", ") + (p.pincode ? ` ${p.pincode}` : "")
    : p.location || "—";

  return (
    <article className="ap-prop pc">
      <button
        type="button"
        className="ap-prop__media pc__media"
        onClick={() => onOpen?.(p.id)}
        aria-label={`View ${p.title}`}
      >
        {p.image ? (
          <PropertyImage property={p} priority={priority} />
        ) : (
          <div className="ap-prop__ph">🏠</div>
        )}

        <span className={`pc__purpose pc__purpose--${purpose || "use"}`}>
          {p.purpose_display || PURPOSE_LABEL[purpose] || p.purpose}
        </span>

        <span className={`pc__verified${p.is_verified ? "" : " pc__verified--pending"}`}>
          {p.is_verified ? <BadgeCheck size={13} /> : <Clock3 size={13} />}{" "}
          {p.is_verified ? LISTING_BADGES.LEGALLY_VERIFIED : LISTING_BADGES.VERIFICATION_PENDING}
        </span>
      </button>

      {onToggleSave && (
        <button
          type="button"
          className={`pc__save${saved ? " is-saved" : ""}`}
          onClick={() => onToggleSave(p)}
          disabled={saveBusy}
          aria-pressed={saved}
          aria-label={saved ? "Remove from saved" : "Save property"}
        >
          {saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
        </button>
      )}

      <div className="ap-prop__body pc__body">
        <h3>{p.title}</h3>
        <span className="ap-prop__loc">
          <MapPin size={13} style={{ verticalAlign: "-2px" }} /> {loc}
        </span>
        <span className="pc__meta">
          {[p.property_type, p.bedrooms ? `${p.bedrooms} bd` : null,
            p.bathrooms ? `${p.bathrooms} ba` : null]
            .filter(Boolean)
            .join(" · ")}
        </span>

        <div className="pc__row">
          <Price amount={p.price} className="ap-prop__price" />
          {p.is_protected && (
            <span className="pc__protected">
              <ShieldCheck size={13} /> {LISTING_BADGES.PROTECTION_ACTIVE}
            </span>
          )}
        </div>
      </div>

      <div className="ap-prop__foot pc__foot">
        <button className="hm-btn hm-btn--ghost hm-btn--block" onClick={() => onOpen?.(p.id)}>
          View property
        </button>
        {showOwnerTag && isOwner && <span className="ap-badge ap-badge--neutral">Yours</span>}
      </div>
    </article>
  );
}

// Memoised: list pages re-render on every filter keystroke / bookmark
// toggle, but a card only needs to re-render when its own props change.
export default memo(PropertyCard);
