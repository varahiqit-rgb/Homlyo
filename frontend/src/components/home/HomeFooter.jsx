import { BrandLogo } from "../ui/BrandMark";
import { HOMLYO_VALUES, HOMLYO_VALUES_TEXT } from "./homeValues";

/**
 * Footer (midnight). Only links that work today: in-page sections and the
 * account pages. Social, Privacy and Terms links are added only when those
 * accounts and pages exist (the old placeholder "#" social links are gone).
 */
export default function HomeFooter({ navigateTo }) {
  const scrollTo = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  const link = (label, onClick) => (
    <li>
      <button type="button" className="hm-link" onClick={onClick}>
        {label}
      </button>
    </li>
  );

  return (
    <footer className="hm-footer">
      <div className="hm-container">
        <div className="hm-footer__grid">
          <div>
            <p className="hm-footer__brand">
              <BrandLogo size={34} />
            </p>
            <ul className="hm-vdot hm-vdot--on-dark" aria-hidden="true">
              {HOMLYO_VALUES.map(({ key, label }) => (
                <li key={key} className={`is-${key}`}>
                  {label}
                </li>
              ))}
            </ul>
            <p className="hm-visually-hidden">{HOMLYO_VALUES_TEXT}</p>
            <p className="hm-footer__about">
              Property search, legal verification and property protection, in
              one place.
            </p>
          </div>

          <div>
            <h3>Discover</h3>
            <ul>
              {link("Recently listed", () => scrollTo("marketplace"))}
              {link("Property categories", () => scrollTo("categories"))}
              {link("How it works", () => scrollTo("how"))}
            </ul>
          </div>

          <div>
            <h3>Verify &amp; secure</h3>
            <ul>
              {link("How verification works", () => scrollTo("verification"))}
              {link("Protection plans", () => scrollTo("plans"))}
              {link("Our services", () => scrollTo("services"))}
            </ul>
          </div>

          <div>
            <h3>Account</h3>
            <ul>
              {link("Sign in", () => navigateTo("login"))}
              {link("Create account", () => navigateTo("register"))}
              {link("FAQ", () => scrollTo("faq"))}
              {link("Contact us", () => scrollTo("enquiry"))}
            </ul>
          </div>
        </div>

        <div className="hm-footer__bottom">
          <span>© {new Date().getFullYear()} HOMLYO. All rights reserved.</span>
          <span>Listings are for property in India.</span>
        </div>
      </div>
    </footer>
  );
}
