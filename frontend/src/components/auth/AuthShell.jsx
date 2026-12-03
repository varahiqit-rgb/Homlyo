import HeroPicture from "../common/HeroPicture";
import { IconArrowRight, IconCheckCircle } from "../home/icons";
import "./auth.css";

// Trust points shown on the branded left panel of every auth screen.
const TRUST = [
  "Bank-grade security & encrypted sessions",
  "OTP-verified accounts",
  "Server-verified payments only",
];

/**
 * Shared split-screen shell for every authentication screen
 * (Login / Register / OTP / Forgot / Reset).
 *
 *   Left  : the SAME hero image used on the Home Page + the
 *           135deg navy->blue overlay + brand content.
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
        {/* Same asset + overlay as the Home hero for visual continuity */}
        <div className="au-brand__bg" aria-hidden="true">
          <HeroPicture sizes="(max-width: 920px) 1px, 50vw" />
          <span className="au-brand__overlay" />
        </div>

        <div className="au-brand__top">
          <button
            type="button"
            className="au-brand__logo"
            onClick={() => navigateTo && navigateTo("home")}
          >
            <span className="hm-brand__mark">H</span> HOMLYO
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
          <h2>Discover. Verify. Secure.</h2>
          <p>
            Your trusted platform for property security, expert legal
            verification and trusted real-estate listings.
          </p>
          <ul className="au-brand__list">
            {TRUST.map((t) => (
              <li key={t}>
                <IconCheckCircle width={16} height={16} /> {t}
              </li>
            ))}
          </ul>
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
