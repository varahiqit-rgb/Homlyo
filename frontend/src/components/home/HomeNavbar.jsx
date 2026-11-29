import { useEffect, useState } from "react";
import { IconArrowRight } from "./icons";

const LINKS = [
  { id: "home", label: "Home" },
  { id: "services", label: "Services" },
  { id: "how", label: "How it works" },
  { id: "enquiry", label: "Contact" },
];

/**
 * Fixed navbar converted from the reference:
 *  - adds `.is-scrolled` after 50px (shrinks + blurs)
 *  - smooth-scrolls to in-page sections, offset by navbar height
 *  - collapses to a toggle menu under 900px
 *  - "Sign in" / "Get started" route into the real auth flow
 */
export default function HomeNavbar({ navigateTo }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState("home");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 50);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const goToSection = (id) => {
    setOpen(false);
    setActive(id);
    const el = document.getElementById(id);
    if (!el) return;
    const navH =
      document.querySelector(".hm-nav")?.offsetHeight || 76;
    const top = el.getBoundingClientRect().top + window.pageYOffset - navH;
    window.scrollTo({ top, behavior: "smooth" });
  };

  return (
    <nav className={`hm-nav${scrolled ? " is-scrolled" : ""}`} aria-label="Primary">
      <div className="hm-container hm-nav__inner">
        <button
          type="button"
          className="hm-brand"
          onClick={() => goToSection("home")}
          aria-label="HOMLYO home"
        >
          <span className="hm-brand__mark">H</span> HOMLYO
        </button>

        <button
          type="button"
          className="hm-nav__toggle"
          aria-expanded={open}
          aria-controls="hm-nav-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            {open ? (
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            ) : (
              <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
            )}
          </svg>
        </button>

        <ul id="hm-nav-menu" className={`hm-nav__links${open ? " is-open" : ""}`}>
          {LINKS.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                className={`hm-nav__link${active === l.id ? " is-active" : ""}`}
                onClick={() => goToSection(l.id)}
              >
                {l.label}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className="hm-nav__link"
              onClick={() => {
                setOpen(false);
                navigateTo("login");
              }}
            >
              Sign in
            </button>
          </li>
          <li className="hm-nav__cta">
            <button
              type="button"
              className="hm-btn"
              onClick={() => {
                setOpen(false);
                navigateTo("register");
              }}
            >
              Get started <IconArrowRight width={16} height={16} />
            </button>
          </li>
        </ul>
      </div>
    </nav>
  );
}
