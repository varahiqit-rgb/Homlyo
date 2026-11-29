import { useScrollReveal } from "../../hooks/useScrollReveal";

/**
 * How it works — the 7-stage platform flow reference condensed to the
 * 4 steps a new user actually takes. Product-accurate, no invented data.
 */
const STEPS = [
  {
    n: 1,
    title: "Create your account",
    text: "Register and confirm your email with a one-time verification code.",
  },
  {
    n: 2,
    title: "Add or find a property",
    text:
      "List your property for verification, or browse trusted listings from your dashboard.",
  },
  {
    n: 3,
    title: "Choose a security plan",
    text:
      "Pick the protection or verification plan that fits, then review your order.",
  },
  {
    n: 4,
    title: "Pay securely & go live",
    text:
      "Complete a server-verified payment. Your plan activates and you get a receipt by email.",
  },
];

export default function HowItWorksSection() {
  const ref = useScrollReveal();

  return (
    <section id="how" className="hm-section hm-steps" ref={ref}>
      <div className="hm-container">
        <div className="hm-section-head hm-reveal">
          <span className="hm-eyebrow">How it works</span>
          <h2>From sign-up to secured in four steps</h2>
          <p>
            Login is required before selecting any service — so every order is
            tracked to your account.
          </p>
        </div>

        <ol className="hm-grid-4" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {STEPS.map((s, i) => (
            <li key={s.n} className={`hm-step hm-reveal hm-reveal-${i + 1}`}>
              <span className="hm-step__num" aria-hidden="true">
                {s.n}
              </span>
              <h4>{s.title}</h4>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
