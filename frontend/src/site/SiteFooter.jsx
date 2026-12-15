import { BrandLogo } from "../components/ui/BrandMark";
import CallHomlyo from "../components/common/CallHomlyo";
import { FOOTER_COLUMNS } from "./navigation";

/** Public footer. Only real destinations; no social links or claims we
 * can't back up. */
export default function SiteFooter({ navigateTo }) {
  const year = new Date().getFullYear();
  return (
    <footer className="st-footer">
      <div className="st-wrap st-footer__grid">
        <div className="st-footer__brand">
          <BrandLogo size={34} tone="reverse" />
          <p>
            Discover, verify and secure property in India. Listing on HOMLYO is free; property
            verification and protection are separate, optional services.
          </p>
          <p className="st-footer__contact">
            <CallHomlyo className="st-footer__call" />
          </p>
        </div>
        {FOOTER_COLUMNS.map((col) => (
          <nav key={col.title} aria-label={col.title} className="st-footer__col">
            <p className="st-footer__title">{col.title}</p>
            <ul>
              {col.links.map((l) => (
                <li key={l.label}>
                  <button type="button" onClick={() => navigateTo(l.to)}>{l.label}</button>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="st-wrap st-footer__legal">
        <p>© {year} HOMLYO. Listings are published by their owners, agents and builders; HOMLYO does not own the properties shown.</p>
        <p>Calculators and guides give general estimates and information only. They are not legal, tax or financial advice.</p>
      </div>
    </footer>
  );
}
