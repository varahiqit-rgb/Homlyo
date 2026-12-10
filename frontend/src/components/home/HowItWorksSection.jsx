import { useScrollReveal } from "../../hooks/useScrollReveal";

/**
 * How it works - three journeys that share one account. Each step is
 * something the product does today (no payments promised while online
 * payments are off; owners receive messages as notifications and e-mail).
 */
const JOURNEYS = [
  {
    key: "discover",
    label: "For buyers & tenants",
    steps: [
      "Create a free account",
      "Search and filter listings across India",
      "Save listings and message owners through HOMLYO",
    ],
  },
  {
    key: "verify",
    label: "For owners",
    steps: [
      "List your property (your first 5 listings are free)",
      "Optionally request legal verification",
      "Receive buyers' messages as notifications and e-mail",
    ],
  },
  {
    key: "secure",
    label: "For protection",
    steps: [
      "Request a security assessment",
      "Choose a protection plan",
      "See inspection reports as they are filed",
    ],
  },
];

export default function HowItWorksSection() {
  const ref = useScrollReveal();

  return (
    <section id="how" className="hm-section hm-band--bg hm-steps" ref={ref}>
      <div className="hm-container">
        <div className="hm-section-head hm-section-head--left hm-reveal">
          <span className="hm-eyebrow">How it works</span>
          <h2>
            Three journeys, <em>one account</em>
          </h2>
          <p>You sign in before using a service, so everything is tracked to your account.</p>
        </div>

        <div className="hm-grid-3">
          {JOURNEYS.map((j, i) => (
            <div key={j.key} className={`hm-journey hm-reveal hm-reveal-${i + 1}`}>
              <span className={`hm-pill hm-pill--${j.key}`}>{j.label}</span>
              <ol>
                {j.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
