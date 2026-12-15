import { memo } from "react";
import { MapPin, ShieldCheck, BadgeCheck, Clock3, Bookmark, BookmarkCheck, House, GitCompareArrows, Briefcase } from "lucide-react";

import { propertyTypeLabel } from "../../constants/finder";

import { LISTING_BADGES } from "../../constants/serviceNames";
import Price from "./Price";
import PerSqft from "./PerSqft";
import PropertyImage from "./PropertyImage";
import "./PropertyCard.css";
import { displayLabel } from "../../utils/displayLabel";

const PURPOSE_LABEL = { sale: "For sale", rent: "For rent", lease: "For lease", use: "Personal use" };

// Verification is opt-in: a listing whose owner never asked for it shows
// no verification badge at all (it is not "pending").
const IN_PROGRESS = new Set(["pending", "in_review"]);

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
  onToggleCompare,
  compared = false,
}) {
  const vstatus = p.verification_status || (p.is_verified ? "approved" : "");
  const verified = Boolean(p.is_verified) || vstatus === "approved";
  const inProgress = !verified && IN_PROGRESS.has(vstatus);
  const pro = p.verified_professional;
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
          <div className="ap-prop__ph pc__ph">
            <House size={32} aria-hidden="true" />
            <span>Photos not added yet</span>
          </div>
        )}

        <span className={`pc__purpose pc__purpose--${purpose || "use"}`}>
          {displayLabel(p.purpose_display) || PURPOSE_LABEL[purpose] || p.purpose}
        </span>

        {(verified || inProgress) && (
          <span className={`pc__verified${verified ? "" : " pc__verified--pending"}`}>
            {verified ? <BadgeCheck size={13} /> : <Clock3 size={13} />}{" "}
            {verified ? LISTING_BADGES.LEGALLY_VERIFIED : "Verification in progress"}
          </span>
        )}
        {p.moderation_hold && <span className="pc__hold">On hold: only you can see it</span>}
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
          {[propertyTypeLabel(p.property_type) || displayLabel(p.property_type_display) || p.property_type,
            p.bedrooms ? `${p.bedrooms} bd` : null,
            p.bathrooms ? `${p.bathrooms} ba` : null]
            .filter(Boolean)
            .join(" · ")}
        </span>

        {pro && (
          <span className="pc__pro">
            <Briefcase size={12} aria-hidden="true" /> Verified {pro.kind === "builder" ? "builder" : "agent"}
          </span>
        )}
        <div className="pc__row">
          <Price amount={p.price} className="ap-prop__price" />
          {p.is_protected && (
            <span className="pc__protected">
              <ShieldCheck size={13} /> {LISTING_BADGES.PROTECTION_ACTIVE}
            </span>
          )}
        </div>
        {/* This listing's own rate: rates differ by locality, so it is
            worked out per property, never shown as one site-wide figure. */}
        <PerSqft property={p} className="pc__psf" />
      </div>

      <div className="ap-prop__foot pc__foot">
        <button className="hm-btn hm-btn--ghost hm-btn--block" onClick={() => onOpen?.(p.id)}>
          View property
        </button>
        {onToggleCompare && (
          <button
            type="button"
            className={`pc__compare${compared ? " is-on" : ""}`}
            onClick={() => onToggleCompare(p)}
            aria-pressed={compared}
            aria-label={compared ? `Remove ${p.title} from compare` : `Add ${p.title} to compare`}
            title={compared ? "In compare" : "Compare"}
          >
            <GitCompareArrows size={16} aria-hidden="true" />
          </button>
        )}
        {showOwnerTag && isOwner && <span className="ap-badge ap-badge--neutral">Yours</span>}
      </div>
    </article>
  );
}

// Memoised: list pages re-render on every filter keystroke / bookmark
// toggle, but a card only needs to re-render when its own props change.
export default memo(PropertyCard);
