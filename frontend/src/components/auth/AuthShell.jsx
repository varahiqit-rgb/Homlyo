import { IconArrowRight, IconCheckCircle } from "../home/icons";
import { BrandLogo } from "../ui/BrandMark";
import { HOMLYO_VALUES } from "../home/homeValues";
import Visual from "../../site/media/Visual";
import "./auth.css";

// Points shown on the branded panel of every auth screen. Each one is
// true of the product today (Phase 1 claim check).
const TRUST = [
  "Accounts are confirmed with a code sent to your e-mail",
  "Your phone and e-mail are never shown on your listings",
  "Verification documents are seen only by you and the legal team",
];

/**
 * Shared split-screen shell for every authentication screen
 * (Login / Register / OTP / Forgot / Reset).
 *
 *   Left  : midnight brand panel (no photo) + brand content.
 *   Right : the form (passed in as `children`).
 *
 * This component is purely presentational - no auth / token logic lives
 * here, so redesigning it can never weaken the security flow.
 */
export default function AuthShell({
  navigateTo,
  title,
  subtitle,
  children,
  switchPrompt,
  switchLabel,
  switchTo,
}) {
  return (
    <div className="au-page">
      {/* ---------------- Branded visual panel ---------------- */}
      <aside className="au-brand">

        <div className="au-brand__top">
          <button
            type="button"
            className="au-brand__logo"
            onClick={() => navigateTo && navigateTo("home")}
          >
            <BrandLogo size={32} />
          </button>
          {navigateTo && (
            <button type="button" className="au-back" onClick={() => navigateTo("home")}>
              <IconArrowRight
                width={16}
                height={16}
                style={{ transform: "rotate(180deg)" }}
              />
              Back to home
            </button>
          )}
        </div>

        <div className="au-brand__mid">
          <ul className="hm-vdot hm-vdot--on-dark" aria-label="HOMLYO values">
            {HOMLYO_VALUES.map(({ key, label }) => (
              <li key={key} className={`is-${key}`}>
                {" "}{label}{" "}
              </li>
            ))}
          </ul>
          <h2 className="hm-serif">
            Find a home you can <em>trust.</em>
          </h2>
          <p>
            Property search, legal verification and property protection, in
            one account.
          </p>
          <ul className="au-brand__list">
            {TRUST.map((t) => (
              <li key={t}>
                <IconCheckCircle width={16} height={16} /> {t}
              </li>
            ))}
          </ul>
          <Visual category="villas" seed={3} mood="dusk" className="au-brand__photo" alt="A modern home at dusk" />
        </div>

        <p className="au-brand__foot">
          &copy; {new Date().getFullYear()} HOMLYO. All rights reserved.
        </p>
      </aside>

      {/* ---------------- Form panel ---------------- */}
      <main className="au-form-wrap" id="main-content" tabIndex={-1}>
        <div className="au-card">
          <div className="au-card__head">
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>

          {children}

          {switchPrompt && (
            <p className="au-switch">
              {switchPrompt}
              <button type="button" onClick={() => navigateTo(switchTo)}>
                {switchLabel}
              </button>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
