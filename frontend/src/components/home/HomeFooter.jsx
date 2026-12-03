import { IconFacebook, IconTwitter, IconInstagram } from "./icons";
import { HOMLYO_VALUES_TEXT } from "./homeValues";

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
            <p className="hm-footer__brand">
              <span className="hm-brand__mark" aria-hidden="true">H</span> HOMLYO
            </p>
            <p className="hm-footer__values">{HOMLYO_VALUES_TEXT}</p>
            <p>
              Trusted property search, expert legal verification and 24/7
              property protection — in one platform.
            </p>
          </div>

          <div>
            <h3>Quick Links</h3>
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
                  How It Works
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3>Account</h3>
            <ul>
              <li>
                <button type="button" className="hm-link" onClick={() => navigateTo("login")}>
                  Sign In
                </button>
              </li>
              <li>
                <button type="button" className="hm-link" onClick={() => navigateTo("register")}>
                  Create Account
                </button>
              </li>
              <li>
                <button type="button" className="hm-link" onClick={() => scrollTo("enquiry")}>
                  Contact Us
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3>Connect</h3>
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
