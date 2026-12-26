import { useRef } from "react";

import FloatingWhatsAppButton from "../components/common/FloatingWhatsAppButton";
import { useSiteEffects } from "./effects";
import { BackToTop } from "./Motion";
import SiteFooter from "./SiteFooter";
import SiteHeader from "./SiteHeader";
import "./site.css";

/** Public page frame: header with mega menus, <main>, footer. */
export default function SiteLayout({ navigateTo, active, children, tone = "", overlay = false }) {
  const root = useRef(null);
  useSiteEffects(root);
  return (
    <div ref={root} className={`st-page${tone ? ` st-page--${tone}` : ""}${overlay ? " st-page--overlay" : ""}`}>
      <div className="st-progress" aria-hidden="true" />
      <SiteHeader navigateTo={navigateTo} active={active} overlay={overlay} />
      <main id="main-content" tabIndex={-1} className="st-main">
        {children}
      </main>
      <SiteFooter navigateTo={navigateTo} />
      <FloatingWhatsAppButton />
      <BackToTop />
    </div>
  );
}

/** Page heading band used by inner public pages. */
export function PageHero({ eyebrow, title, lede, tone = "neutral", children, crumbs, navigateTo }) {
  return (
    <section className={`st-hero-band st-hero-band--${tone}`}>
      <div className="st-wrap">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="st-crumbs">
            <ol>
              {crumbs.map((c, i) => (
                <li key={c.label}>
                  {c.to && i < crumbs.length - 1 ? (
                    <button type="button" onClick={() => navigateTo(c.to)}>{c.label}</button>
                  ) : (
                    <span aria-current="page">{c.label}</span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        )}
        {eyebrow && <p className="st-eyebrow">{eyebrow}</p>}
        <h1 className="st-display">{title}</h1>
        {lede && <p className="st-lede">{lede}</p>}
        {children}
      </div>
    </section>
  );
}
