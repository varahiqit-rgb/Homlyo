import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Menu, X, GitCompareArrows, LayoutDashboard, LogIn } from "lucide-react";

import { useAuth } from "../auth/AuthContext";
import { BrandLogo } from "../components/ui/BrandMark";
import { COMPARE_KEY, useLocalList } from "../utils/localLists";
import { MEGA_MENU } from "./navigation";

/**
 * Public site header with mega menus (Buy · Rent & Lease · Sell · Projects ·
 * Verify · Secure · Tools & Guides). Every link is a real destination: a
 * search with its filters in the URL, a tool, a guide or a member page.
 *
 * Keyboard: each menu is a disclosure button (aria-expanded); Esc closes
 * and returns focus to the button. On small screens the menus become an
 * accordion inside a drawer.
 */
export default function SiteHeader({ navigateTo, active = "", overlay = false }) {
  const { isAuthenticated, user } = useAuth();
  const [open, setOpen] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const compare = useLocalList(COMPARE_KEY);
  const barRef = useRef(null);
  // Over a photo hero the bar is transparent until the page scrolls (runs
  // regardless of reduced motion, so text never sits white on a light page).
  const [atTop, setAtTop] = useState(() => (typeof window === "undefined" ? true : window.scrollY < 40));
  useEffect(() => {
    if (!overlay) return undefined;
    const onScroll = () => setAtTop(window.scrollY < 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [overlay]);
  const clear = overlay && atTop && !open && !drawer;

  // Mouse users: open a menu on hover (short intent delay), close shortly
  // after the pointer leaves the header. Touch and keyboard keep click/Enter.
  const hoverTimer = useRef(0);
  const hoverOpened = useRef(false);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  const hoverOpen = (key) => (e) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      hoverOpened.current = true;
      setOpen(key);
    }, open ? 0 : 70);
  };
  const hoverClose = (e) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setOpen(null), 200);
  };
  const clickMenu = (key) => {
    clearTimeout(hoverTimer.current);
    // Clicking a menu the mouse already opened keeps it open (it closes
    // when the pointer leaves, on Esc or on an outside click).
    if (open === key && hoverOpened.current) return;
    hoverOpened.current = false;
    setOpen((o) => (o === key ? null : key));
  };

  useEffect(() => {
    if (!open && !drawer) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (open) {
        barRef.current?.querySelector(`[data-menu="${open}"]`)?.focus();
        setOpen(null);
      }
      setDrawer(false);
    };
    const onClick = (e) => {
      if (open && barRef.current && !barRef.current.contains(e.target)) setOpen(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open, drawer]);

  // Place the open panel under its own button, kept inside the page edges.
  // Wide (3-column) panels end up spanning the container; compact ones sit
  // under their menu. Runs before paint, so the panel never jumps.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const head = barRef.current;
      const panel = head?.querySelector(`#mega-${open}`);
      const btn = head?.querySelector(`[data-menu="${open}"]`);
      const wrap = head?.querySelector(".st-header__bar");
      if (!panel || !btn || !wrap) return;
      const h = head.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      const b = btn.getBoundingClientRect();
      const cs = getComputedStyle(wrap);
      const minX = w.left + parseFloat(cs.paddingLeft || 0) - h.left;
      const maxX = w.right - parseFloat(cs.paddingRight || 0) - h.left - panel.offsetWidth;
      const centre = b.left + b.width / 2 - h.left;
      const x = Math.max(minX, Math.min(centre - panel.offsetWidth / 2, maxX));
      panel.style.left = `${Math.round(x)}px`;
      panel.style.setProperty("--arrow-x", `${Math.round(centre - x)}px`);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  useEffect(() => {
    document.body.classList.toggle("st-noscroll", drawer);
    return () => document.body.classList.remove("st-noscroll");
  }, [drawer]);

  const go = (target) => {
    setOpen(null);
    setDrawer(false);
    navigateTo(target);
  };

  const firstName = (user?.name || "").trim().split(/\s+/)[0];

  return (
    <header className={`st-header${clear ? " is-overlay" : ""}`} ref={barRef} onPointerLeave={hoverClose}>
      <div className="st-header__bar st-wrap">
        <button type="button" className="st-brand" onClick={() => go("home")} aria-label="HOMLYO home">
          <BrandLogo size={32} />
        </button>

        <nav className="st-nav" aria-label="Main">
          {MEGA_MENU.map((menu) => (
            <div key={menu.key} className={`st-nav__item${open === menu.key ? " is-open" : ""}`} onPointerEnter={hoverOpen(menu.key)}>
              <button
                type="button"
                data-menu={menu.key}
                className={`st-nav__btn${active === menu.key ? " is-current" : ""}`}
                aria-expanded={open === menu.key}
                aria-controls={`mega-${menu.key}`}
                onClick={() => clickMenu(menu.key)}
              >
                {menu.label} <ChevronDown size={14} aria-hidden="true" />
              </button>
              {open === menu.key && (
                <div className={`st-mega st-mega--${menu.tone} st-mega--cols-${menu.columns.length}`} id={`mega-${menu.key}`}>
                  <div className="st-mega__intro">
                    <p className="st-eyebrow">{menu.eyebrow}</p>
                    <p className="st-mega__lede">{menu.lede}</p>
                    {menu.cta && (
                      <button type="button" className="st-link" onClick={() => go(menu.cta.to)}>
                        {menu.cta.label} →
                      </button>
                    )}
                  </div>
                  {menu.columns.map((col) => (
                    <div className="st-mega__col" key={col.title}>
                      <p className="st-mega__title">{col.title}</p>
                      <ul>
                        {col.links.map((l) => (
                          <li key={l.label}>
                            <button type="button" onClick={() => go(l.to)}>
                              <span>{l.label}</span>
                              {l.hint && <small>{l.hint}</small>}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>

        <div className="st-header__actions">
          {compare.length > 0 && (
            <button type="button" className="st-iconbtn" onClick={() => go("compare")}
              aria-label={`Compare ${compare.length} properties`}>
              <GitCompareArrows size={18} aria-hidden="true" />
              <span className="st-count">{compare.length}</span>
            </button>
          )}
          {isAuthenticated ? (
            <button type="button" className="st-btn st-btn--ink st-hide-sm" onClick={() => go("dashboard")}>
              <LayoutDashboard size={16} aria-hidden="true" /> {firstName ? `${firstName}'s dashboard` : "Dashboard"}
            </button>
          ) : (
            <>
              <button type="button" className="st-btn st-btn--ghost st-hide-sm" onClick={() => go("login")}>
                <LogIn size={16} aria-hidden="true" /> Sign in
              </button>
              <button type="button" className="st-btn st-btn--violet st-hide-sm" onClick={() => go("add-property")}>
                List a property
              </button>
            </>
          )}
          <button type="button" className="st-iconbtn st-show-md" aria-label="Open menu"
            aria-expanded={drawer} onClick={() => setDrawer(true)}>
            <Menu size={20} />
          </button>
        </div>
      </div>

      {drawer && (
        <div className="st-drawer" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="st-drawer__head">
            <BrandLogo size={28} />
            <button type="button" className="st-iconbtn" aria-label="Close menu" onClick={() => setDrawer(false)}>
              <X size={20} />
            </button>
          </div>
          <div className="st-drawer__body">
            {MEGA_MENU.map((menu) => (
              <details key={menu.key} className="st-acc">
                <summary>{menu.label}</summary>
                {menu.columns.map((col) => (
                  <div key={col.title} className="st-acc__col">
                    <p className="st-mega__title">{col.title}</p>
                    {col.links.map((l) => (
                      <button type="button" key={l.label} onClick={() => go(l.to)}>{l.label}</button>
                    ))}
                  </div>
                ))}
              </details>
            ))}
            <button type="button" className="st-acc__link" onClick={() => go("why-homlyo")}>Why HOMLYO</button>
          </div>
          <div className="st-drawer__foot">
            {isAuthenticated ? (
              <button type="button" className="st-btn st-btn--ink st-btn--block" onClick={() => go("dashboard")}>
                Go to my dashboard
              </button>
            ) : (
              <>
                <button type="button" className="st-btn st-btn--violet st-btn--block" onClick={() => go("register")}>
                  Create a free account
                </button>
                <button type="button" className="st-btn st-btn--ghost st-btn--block" onClick={() => go("login")}>
                  Sign in
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
