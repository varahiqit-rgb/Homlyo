import { ShieldCheck } from "lucide-react";
import { useScrollReveal } from "../../hooks/useScrollReveal";
import { IconArrowRight } from "./icons";

/**
 * Protection plans teaser. The plans API needs a session, so the Home Page
 * shows only the three plan tiers (SecurityPlan.plan_type) - no prices,
 * durations or features are written here; they are read live on the
 * Protection Plans page after sign-in.
 *
 * Nothing is said here about payments: the payments config endpoint needs
 * a session, so a guest page cannot know whether checkout is on. Signed-in
 * plan pages show the existing "payments unavailable" notice.
 */
const TIERS = ["Basic", "Standard", "Premium"];

export default function PlansSection({ navigateTo, requireAuth }) {
  const ref = useScrollReveal();
  const open = () => requireAuth(() => navigateTo("security-plans"), "security-plans");

  return (
    <section id="plans" className="hm-section hm-band--paper hm-plans" ref={ref}>
      <div className="hm-container">
        <div className="hm-section-head hm-section-head--left hm-reveal">
          <span className="hm-eyebrow hm-eyebrow--secure">Secure</span>
          <h2>
            Protection <em>plans</em>
          </h2>
          <p>
            Plan prices, durations and what each plan includes are shown on
            the Protection Plans page after you sign in.
          </p>
        </div>

        <ul className="hm-plans__grid">
          {TIERS.map((tier, i) => (
            <li key={tier} className={`hm-plan hm-reveal hm-reveal-${i + 1}${i === 1 ? " hm-plan--mid" : ""}`}>
              <span className="hm-ic hm-ic--secure" aria-hidden="true">
                <ShieldCheck size={20} />
              </span>
              <h3>{tier}</h3>
              <button type="button" className={`hm-btn hm-btn--block${i === 1 ? "" : " hm-btn--ghost"}`} onClick={open}>
                View {tier} plan <IconArrowRight width={16} height={16} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
