import { useScrollReveal } from "../../hooks/useScrollReveal";
import { IconArrowRight, IconCheckCircle } from "./icons";
import { HOMLYO_VALUES, valueFor } from "./homeValues";

/**
 * The three HOMLYO services, one per value (Discover / Verify / Secure).
 * Property Finder, Property Verification and Property Protection are
 * deliberately distinct - never conflated - per the service naming rules.
 *
 * Every benefit below is a feature that exists in the code today
 * (checked for Phase 1); nothing about payments is promised while online
 * payments are switched off.
 */
const SERVICES = [
  {
    value: valueFor("discover"),
    tagline: "Find the right property",
    text: "Search properties listed by owners across India, or list your own.",
    benefits: [
      "Filter by purpose: For Sale, For Rent or In Use",
      "Filter by state, city, locality and PIN code",
      "Message owners through HOMLYO without sharing your phone or e-mail",
      "Your first 5 listings are free",
    ],
    who: "Buyers and tenants looking for a property, and owners who want to list one.",
    cta: "Search properties",
    action: "scroll",
  },
  {
    value: valueFor("verify"),
    tagline: "Have the papers checked",
    text: "Optional legal and document verification of your property's paperwork by HOMLYO's legal team.",
    benefits: [
      "Upload ownership documents privately: only you and the legal team see them",
      "Follow each step from request to decision",
      "Correct and resubmit if the legal team asks for changes",
      "Verified listings carry the “Legally verified” badge",
    ],
    who: "Owners who want their listing legally reviewed.",
    cta: "Start Property Verification",
    action: "verification",
  },
  {
    value: valueFor("secure"),
    tagline: "Protect what you own",
    text: "Protection for a property you own: an assessment, an on-site inspection where needed, and a plan you choose.",
    benefits: [
      "Request a security assessment for your property",
      "Choose a Basic, Standard or Premium plan",
      "Inspection reports in your dashboard",
    ],
    who: "Owners who want a property they own inspected and protected.",
    cta: "Explore protection plans",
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
    <section id="services" className="hm-section hm-band--white hm-services" ref={ref}>
      <div className="hm-container">
        <div className="hm-section-head hm-section-head--left hm-reveal">
          <ul className="hm-vdot" aria-label="HOMLYO services">
            {HOMLYO_VALUES.map(({ key, label }) => (
              <li key={key} className={`is-${key}`}>
                {label}
              </li>
            ))}
          </ul>
          <h2>
            Everything a property needs, <em>in one place</em>
          </h2>
          <p>
            Three independent services. Listing a property never requires
            verification or protection: use only what you need.
          </p>
        </div>

        <div className="hm-grid-3">
          {SERVICES.map((svc, i) => {
            const { Icon, label, service, key } = svc.value;
            return (
              <article
                key={key}
                id={`service-${key}`}
                className={`hm-service hm-service--${key} hm-reveal hm-reveal-${i + 1}`}
              >
                <div className="hm-service__top">
                  <span className={`hm-ic hm-ic--${key} hm-ic--lg`} aria-hidden="true">
                    <Icon width={24} height={24} />
                  </span>
                  <span className="hm-service__value">{label}</span>
                </div>
                <h3>{service}</h3>
                <p className="hm-service__tagline">{svc.tagline}</p>
                <p className="hm-service__text">{svc.text}</p>
                <ul className="hm-service__benefits">
                  {svc.benefits.map((b) => (
                    <li key={b}>
                      <IconCheckCircle width={16} height={16} aria-hidden="true" /> {b}
                    </li>
                  ))}
                </ul>
                <p className="hm-service__who">
                  <strong>Best for:</strong> {svc.who}
                </p>
                <button type="button" className="hm-btn hm-btn--ghost hm-btn--block" onClick={() => onCta(svc)}>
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
