import { Building2, Home as HomeIcon, House, LandPlot, Store } from "lucide-react";
import { useScrollReveal } from "../../hooks/useScrollReveal";
import { IconArrowRight } from "./icons";

/**
 * What can be found on HOMLYO - the property types and purposes the
 * listings actually support today (backend Property.PROPERTY_TYPES and
 * PURPOSE_CHOICES). Informational: no counts (no public data source for
 * them) and no per-type links (the search hand-off carries free text only).
 * One action opens the real search, behind the usual sign-in prompt.
 */
const TYPES = [
  { label: "Apartments", Icon: Building2 },
  { label: "Villas", Icon: HomeIcon },
  { label: "Houses", Icon: House },
  { label: "Plots", Icon: LandPlot },
  { label: "Commercial", Icon: Store },
];

const PURPOSES = ["For Sale", "For Rent", "In Use"];

export default function CategoriesSection({ navigateTo, requireAuth }) {
  const ref = useScrollReveal();
  return (
    <section id="categories" className="hm-section hm-band--white hm-categories" ref={ref}>
      <div className="hm-container">
        <div className="hm-section-head hm-section-head--left hm-reveal">
          <span className="hm-eyebrow hm-eyebrow--discover">Browse by category</span>
          <h2>
            What are you <em>looking for?</em>
          </h2>
          <p>
            Listings are filtered by purpose ({PURPOSES.join(", ")}), state,
            city, locality and PIN code.
          </p>
        </div>
        <ul className="hm-cats hm-reveal hm-reveal-1" aria-label="Property types">
          {TYPES.map(({ label, Icon }) => (
            <li key={label} className="hm-cat">
              <span className="hm-ic hm-ic--discover" aria-hidden="true">
                <Icon size={20} />
              </span>
              <b>{label}</b>
            </li>
          ))}
        </ul>
        <div className="hm-categories__cta hm-reveal hm-reveal-2">
          <button
            type="button"
            className="hm-btn hm-btn--ghost"
            onClick={() => requireAuth(() => navigateTo("properties"), "properties")}
          >
            Browse properties <IconArrowRight width={16} height={16} />
          </button>
        </div>
      </div>
    </section>
  );
}
