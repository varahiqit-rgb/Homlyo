import { useScrollReveal } from "../../hooks/useScrollReveal";
import { IconArrowRight, IconCheckCircle, IconPropertyServices } from "./icons";
import { HOMLYO_VALUES_TEXT, valueFor } from "./homeValues";

/**
 * The three HOMLYO services, one per value (Discover / Verify / Secure),
 * each explained (what / benefits / who it's for) with its own CTA.
 * Property Finder, Property Verification and Property Protection are
 * deliberately distinct - never conflated - per the service naming rules.
 */
const SERVICES = [
  {
    value: valueFor("discover"),
    text: "Search properties listed by owners, or list your own — new listings go live immediately.",
    benefits: [
      "List a property with no approval wait",
      "Filter by purpose: For Sale, For Rent or In Use",
      "5 free listings, then a simple membership",
    ],
    who: "Buyers and tenants looking for a property, and owners who want to list one.",
    cta: "Search Properties",
    action: "scroll",
  },
  {
    value: valueFor("verify"),
    text: "Optional legal and document verification for your property's paperwork, handled by our legal verification team.",
    benefits: [
      "Track progress from request to completion",
      "Documents stay private — only you and the reviewer see them",
      "Edit and resubmit if changes are needed",
    ],
    who: "Owners who want their listing legally reviewed and marked verified.",
    cta: "Start Property Verification",
    action: "verification",
  },
  {
    value: valueFor("secure"),
    text: "Security for a property you own: an assessment, a site inspection if needed, a plan you choose, and activation after payment.",
    benefits: [
      "Property assessment and, if needed, a site inspection",
      "Choose a protection plan that fits",
      "Server-verified payment before activation",
    ],
    who: "Owners who want their property actively monitored and protected.",
    cta: "Explore Protection Plans",
    action: "security-plans",
  },
];

export default function ServicesSection({ navigateTo, requireAuth }) {
  const ref = useScrollReveal();

  const onCta = (svc) => {
    if (svc.action === "scroll") {
      const target = document.getElementById("marketplace");
      // The preview section hides itself when the listings API fails;
      // fall back to the real search, which needs a session.
      if (target) target.scrollIntoView({ behavior: "smooth" });
      else navigateTo("login");
      return;
    }
    requireAuth(() => navigateTo(svc.action), svc.action);
  };

  return (
    <section id="services" className="hm-section hm-services" ref={ref}>
      <div className="hm-container">
        <div className="hm-section-head hm-reveal">
          <span className="hm-eyebrow hm-services__values">{HOMLYO_VALUES_TEXT}</span>
          <h2 className="hm-services__title">
            <span className="hm-services__title-row">
              <span className="hm-services__title-icon" aria-hidden="true">
                <IconPropertyServices />
              </span>
              Our Services
            </span>
          </h2>
          <p>
            Three independent services. Listing a property never requires
            verification or protection — use only what you need.
          </p>
        </div>

        <div className="hm-grid-3">
          {SERVICES.map((svc, i) => {
            const { Icon, label, service, key } = svc.value;
            return (
              <article
                key={key}
                id={`service-${key}`}
                className={`hm-card hm-service hm-reveal hm-reveal-${i + 1}`}
              >
                <div className="hm-service__top">
                  <span className="hm-service__icon" aria-hidden="true">
                    <Icon width={32} height={32} />
                  </span>
                  <span className="hm-service__value">{label}</span>
                </div>
                <h3>{service}</h3>
                <p className="hm-service__text">{svc.text}</p>
                <ul className="hm-service__benefits">
                  {svc.benefits.map((b) => (
                    <li key={b}>
                      <IconCheckCircle width={16} height={16} aria-hidden="true" /> {b}
                    </li>
                  ))}
                </ul>
                <p className="hm-service__who">
                  <strong>Best For:</strong> {svc.who}
                </p>
                <button type="button" className="hm-btn hm-btn--block" onClick={() => onCta(svc)}>
                  {svc.cta} <IconArrowRight width={16} height={16} />
                </button>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
