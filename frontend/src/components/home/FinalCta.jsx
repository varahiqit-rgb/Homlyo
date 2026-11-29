import HeroPicture from "../common/HeroPicture";
import { useScrollReveal } from "../../hooks/useScrollReveal";
import { IconArrowRight, IconShield } from "./icons";

/**
 * Pre-footer account CTA band.
 * Uses the Home hero image + the same 135deg navy->blue overlay so it
 * reads as an intentional part of the page, not a bolt-on.
 * Both CTAs route into the real auth flow.
 */
export default function FinalCta({ navigateTo }) {
  const ref = useScrollReveal();

  return (
    <section id="get-started" className="hm-final-cta" ref={ref}>
      <div className="hm-final-cta__bg" aria-hidden="true">
        <HeroPicture />
        <span className="hm-final-cta__overlay" />
      </div>

      <div className="hm-container hm-final-cta__inner hm-reveal">
        <span className="hm-final-cta__badge">
          <IconShield width={16} height={16} /> Join HOMLYO today
        </span>
        <h2>Secure today. Peace of mind always.</h2>
        <p>
          Create your free account to list a property, request a security plan,
          and manage inspections — or sign in to pick up where you left off.
        </p>

        <div className="hm-final-cta__actions">
          <button
            type="button"
            className="hm-btn hm-btn--lg hm-btn--white"
            onClick={() => navigateTo("register")}
          >
            Create an account <IconArrowRight width={18} height={18} />
          </button>
          <button
            type="button"
            className="hm-btn hm-btn--lg hm-final-cta__ghost"
            onClick={() => navigateTo("login")}
          >
            Already have an account? Sign in
          </button>
        </div>
      </div>
    </section>
  );
}
