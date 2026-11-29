import { IconFacebook, IconTwitter, IconInstagram } from "./icons";

/**
 * Footer — converted from the reference (dark, 4 columns, social row).
 */
export default function HomeFooter({ navigateTo }) {
  const scrollTo = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <footer className="hm-footer">
      <div className="hm-container">
        <div className="hm-footer__grid">
          <div>
            <h3>
              <span style={{ color: "var(--hm-primary)" }}>H</span> HOMLYO
            </h3>
            <p>
              Securing, verifying and simplifying property ownership for
              everyone — 24/7 protection, expert legal verification and
              trusted listings.
            </p>
          </div>

          <div>
            <h5>Quick links</h5>
            <ul>
              <li>
                <button type="button" className="hm-link" onClick={() => scrollTo("home")}>
                  Home
                </button>
              </li>
              <li>
                <button type="button" className="hm-link" onClick={() => scrollTo("services")}>
                  Services
                </button>
              </li>
              <li>
                <button type="button" className="hm-link" onClick={() => scrollTo("how")}>
                  How it works
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h5>Account</h5>
            <ul>
              <li>
                <button type="button" className="hm-link" onClick={() => navigateTo("login")}>
                  Sign in
                </button>
              </li>
              <li>
                <button type="button" className="hm-link" onClick={() => navigateTo("register")}>
                  Create account
                </button>
              </li>
              <li>
                <button type="button" className="hm-link" onClick={() => scrollTo("enquiry")}>
                  Contact us
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h5>Connect</h5>
            <div className="hm-footer__social">
              <a href="#" aria-label="HOMLYO on Facebook">
                <IconFacebook width={18} height={18} />
              </a>
              <a href="#" aria-label="HOMLYO on Twitter">
                <IconTwitter width={18} height={18} />
              </a>
              <a href="#" aria-label="HOMLYO on Instagram">
                <IconInstagram width={18} height={18} />
              </a>
            </div>
          </div>
        </div>

        <div className="hm-footer__bottom">
          © {new Date().getFullYear()} HOMLYO. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
