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
          <IconShield width={16} height={16} /> Join HOMLYO Today
        </span>
        <h2>Secure Today. Peace of Mind Always.</h2>
        <p>
          Create a free account to protect, verify or list a property — or
          sign in to pick up where you left off.
        </p>

        <div className="hm-final-cta__actions">
          <button
            type="button"
            className="hm-btn hm-btn--lg hm-btn--white"
            onClick={() => navigateTo("register")}
          >
            Create an Account <IconArrowRight width={18} height={18} />
          </button>
          <button
            type="button"
            className="hm-btn hm-btn--lg hm-final-cta__ghost"
            onClick={() => navigateTo("login")}
            aria-label="Already have an account? Sign in"
          >
            Sign In
          </button>
        </div>
      </div>
    </section>
  );
}
