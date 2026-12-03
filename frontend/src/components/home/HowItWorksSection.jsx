import { useScrollReveal } from "../../hooks/useScrollReveal";

/**
 * How it works — the 7-stage platform flow reference condensed to the
 * 4 steps a new user actually takes. Product-accurate, no invented data.
 */
const STEPS = [
  {
    n: 1,
    title: "Create Your Account",
    text: "Register, then confirm your email and mobile number with one-time codes.",
  },
  {
    n: 2,
    title: "List or Find a Property",
    text:
      "List your own property, or search trusted listings from your dashboard.",
  },
  {
    n: 3,
    title: "Choose a Service",
    text:
      "Pick the protection or verification option that fits, then review your order.",
  },
  {
    n: 4,
    title: "Pay Securely and Go Live",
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
          <span className="hm-eyebrow">How It Works</span>
          <h2>From Sign-Up to Secured in Four Steps</h2>
          <p>
            You sign in before choosing a service, so every order is tracked
            to your account.
          </p>
        </div>

        <ol className="hm-grid-4 hm-steps__list">
          {STEPS.map((s, i) => (
            <li key={s.n} className={`hm-step hm-reveal hm-reveal-${i + 1}`}>
              <span className="hm-step__num" aria-hidden="true">
                {s.n}
              </span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
