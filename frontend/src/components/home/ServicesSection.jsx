import { useScrollReveal } from "../../hooks/useScrollReveal";
import { IconShield, IconRecords, IconHouse, IconArrowRight, IconCheckCircle } from "./icons";
import { SERVICE_NAMES } from "../../constants/serviceNames";

/**
 * The three HOMLYO services, each explained (what / benefits / who it's
 * for) with its own CTA. Property Marketplace, Property Verification and
 * Property Protection are deliberately distinct - never conflated - per
 * the service naming rules.
 */
const SERVICES = [
  {
    Icon: IconHouse,
    title: SERVICE_NAMES.MARKETPLACE,
    text: "Post a property and it's live immediately, or discover properties posted by other owners.",
    benefits: [
      "Post a listing - no approval wait, no admin gate",
      "Purpose filters: For Sale, For Rent, In Use",
      "5 free listings, then a simple membership",
    ],
    who: "Property owners who want to list, and buyers/tenants who want to browse.",
    cta: "Browse Marketplace",
    action: "scroll",
  },
  {
    Icon: IconRecords,
    title: SERVICE_NAMES.VERIFICATION,
    text: "Optional legal/document verification support for your property's paperwork, handled by our legal verification team.",
    benefits: [
      "Track progress from request to completion",
      "Documents stay private - owner and reviewer only",
      "Edit and resubmit if changes are needed",
    ],
    who: "Owners who want their listing legally reviewed and marked verified.",
    cta: "Start Property Verification",
    action: "verification",
  },
  {
    Icon: IconShield,
    title: SERVICE_NAMES.PROTECTION,
    text: "Security/protection for a property you own - assessment, inspection, a plan you choose, and activation after payment.",
    benefits: [
      "Property assessment and, if needed, a site inspection",
      "Choose a protection plan that fits",
      "Sandbox-verified payment before activation",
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
      document.getElementById("marketplace")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    requireAuth(() => navigateTo(svc.action), svc.action);
  };

  return (
    <section id="services" className="hm-section hm-services" ref={ref}>
      <div className="hm-container">
        <div className="hm-section-head hm-reveal">
          <span className="hm-eyebrow">Our services</span>
          <h2>Three services. Always kept separate.</h2>
          <p>
            {SERVICE_NAMES.MARKETPLACE} listing never requires legal verification or
            protection - each service is independent and clearly labelled.
          </p>
        </div>

        <div className="hm-grid-3">
          {SERVICES.map((svc, i) => (
            <article
              key={svc.title}
              className={`hm-card hm-service hm-reveal hm-reveal-${i + 1}`}
            >
              <div className="hm-service__icon">
                <svc.Icon width={30} height={30} />
              </div>
              <h3>{svc.title}</h3>
              <p>{svc.text}</p>
              <ul className="hm-service__benefits">
                {svc.benefits.map((b) => (
                  <li key={b}><IconCheckCircle width={15} height={15} /> {b}</li>
                ))}
              </ul>
              <p className="hm-service__who">Useful for: {svc.who}</p>
              <button type="button" className="hm-btn hm-btn--block" onClick={() => onCta(svc)}>
                {svc.cta} <IconArrowRight width={16} height={16} />
              </button>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
