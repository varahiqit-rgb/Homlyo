import { useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  Bookmark,
  CalendarCheck,
  ChevronDown,
  FileCheck2,
  FileUp,
  Home as HomeIcon,
  LayoutGrid,
  Lock,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";

import { BrandLogo } from "../ui/BrandMark";

/**
 * Public site header: logo · Discover ▾ · Verify ▾ · Secure ▾ ·
 * "Post property — free" · Sign in.
 *
 * Menus link only to pages that exist today. Items that need an account
 * (marked with a lock) go through the page's shared sign-in prompt
 * (`requireAuth`), exactly like the existing gated actions; in-page items
 * scroll to their section. Disclosure buttons (click, Enter/Space), Esc
 * closes and returns focus; below 960px a full-height drawer is used.
 */
const MENUS = [
  {
    id: "discover",
    label: "Discover",
    Icon: Search,
    items: [
      { label: "Recently listed", hint: "The newest listings", scroll: "marketplace", Icon: LayoutGrid },
      { label: "Search properties", hint: "Filter by purpose and location", page: "properties", Icon: Search },
      { label: "Saved properties", hint: "Your shortlist", page: "saved-properties", Icon: Bookmark },
      { label: "Post a property", hint: "Your first 5 listings are free", page: "add-property", Icon: Plus },
    ],
  },
  {
    id: "verify",
    label: "Verify",
    Icon: FileCheck2,
    items: [
      { label: "How verification works", hint: "The 5-step legal review", scroll: "verification", Icon: FileCheck2 },
      { label: "Request verification", hint: "Upload documents privately", page: "verification", Icon: FileUp },
    ],
  },
  {
    id: "secure",
    label: "Secure",
    Icon: ShieldCheck,
    items: [
      { label: "Protection plans", hint: "Basic, Standard and Premium", page: "security-plans", Icon: ShieldCheck },
      { label: "How protection works", hint: "Assessment, inspection, plan", scroll: "service-secure", Icon: BadgeCheck },
      { label: "Request a security assessment", hint: "For a property you own", page: "security", Icon: CalendarCheck },
    ],
  },
];

export default function HomeNavbar({ navigateTo, requireAuth }) {
  const [scrolled, setScrolled] = useState(false);
  const [openMenu, setOpenMenu] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [drawerSection, setDrawerSection] = useState("discover");
  const navRef = useRef(null);
  const toggleRefs = useRef({});
  const drawerRef = useRef(null);
  const drawerToggleRef = useRef(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close an open dropdown on outside click or Esc (focus back to its button).
  useEffect(() => {
    if (!openMenu) return undefined;
    const onDown = (e) => {
      if (navRef.current && !navRef.current.contains(e.target)) setOpenMenu(null);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        const btn = toggleRefs.current[openMenu];
        setOpenMenu(null);
        btn?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  // Mobile drawer: lock page scroll, focus inside, Esc / Tab containment.
  useEffect(() => {
    if (!drawer) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const panel = drawerRef.current;
    panel?.querySelector("button")?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") {
        setDrawer(false);
        drawerToggleRef.current?.focus();
        return;
      }
      if (e.key !== "Tab" || !panel) return;
      const focusables = panel.querySelectorAll("button, a[href]");
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [drawer]);

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const navH = navRef.current?.offsetHeight || 72;
    const top = el.getBoundingClientRect().top + window.pageYOffset - navH - 8;
    window.scrollTo({ top, behavior: "smooth" });
  };

  const choose = (item) => {
    setOpenMenu(null);
    setDrawer(false);
    if (item.scroll) {
      scrollToSection(item.scroll);
      return;
    }
    requireAuth(() => navigateTo(item.page), item.page);
  };

  const renderItem = (item, variant) => {
    const { Icon } = item;
    return (
      <li key={item.label}>
        <button type="button" className={`hm-menu__item hm-menu__item--${variant}`} onClick={() => choose(item)}>
          <span className="hm-menu__icon" aria-hidden="true">
            <Icon size={18} />
          </span>
          <span className="hm-menu__text">
            {item.label}
            <small>{item.hint}</small>
          </span>
          {item.page && (
            <span className="hm-menu__lock">
              <Lock size={13} aria-hidden="true" /> <span>Sign in</span>
            </span>
          )}
        </button>
      </li>
    );
  };

  return (
    <nav
      ref={navRef}
      className={`hm-nav${scrolled ? " is-scrolled" : ""}`}
      aria-label="Primary"
    >
      <div className="hm-container hm-nav__inner">
        <button
          type="button"
          className="hm-brand"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="HOMLYO home"
        >
          <BrandLogo size={34} />
        </button>

        <ul className="hm-nav__menus">
          {MENUS.map((menu) => {
            const open = openMenu === menu.id;
            const MenuIcon = menu.Icon;
            return (
              <li key={menu.id} className={`hm-nav__menu is-${menu.id}`}>
                <button
                  type="button"
                  ref={(el) => {
                    toggleRefs.current[menu.id] = el;
                  }}
                  className={`hm-nav__link${open ? " is-open" : ""}`}
                  aria-expanded={open}
                  aria-controls={`hm-menu-${menu.id}`}
                  onClick={() => setOpenMenu(open ? null : menu.id)}
                >
                  <MenuIcon size={16} aria-hidden="true" className="hm-nav__link-icon" />
                  {menu.label}
                  <ChevronDown size={15} aria-hidden="true" className="hm-nav__chev" />
                </button>
                <div id={`hm-menu-${menu.id}`} className="hm-menu" hidden={!open}>
                  <ul>{menu.items.map((item) => renderItem(item, "light"))}</ul>
                </div>
              </li>
            );
          })}
        </ul>

        <span className="hm-nav__spacer" />

        <button
          type="button"
          className="hm-btn hm-btn--sm hm-btn--on-dark hm-nav__post"
          onClick={() => requireAuth(() => navigateTo("add-property"), "add-property")}
        >
          <Plus size={16} aria-hidden="true" /> Post property — free
        </button>
        <button type="button" className="hm-nav__signin" onClick={() => navigateTo("login")}>
          Sign in
        </button>

        <button
          ref={drawerToggleRef}
          type="button"
          className="hm-nav__toggle"
          aria-expanded={drawer}
          aria-controls="hm-drawer"
          aria-label={drawer ? "Close menu" : "Open menu"}
          onClick={() => setDrawer((v) => !v)}
        >
          {drawer ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {drawer && (
        <div
          id="hm-drawer"
          ref={drawerRef}
          className="hm-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <div className="hm-drawer__head">
            <BrandLogo size={30} />
            <button
              type="button"
              className="hm-nav__toggle is-visible"
              aria-label="Close menu"
              onClick={() => {
                setDrawer(false);
                drawerToggleRef.current?.focus();
              }}
            >
              <X size={22} />
            </button>
          </div>
          <div className="hm-drawer__body">
            {MENUS.map((menu) => {
              const expanded = drawerSection === menu.id;
              const MenuIcon = menu.Icon;
              return (
                <div key={menu.id} className={`hm-drawer__section is-${menu.id}`}>
                  <button
                    type="button"
                    className="hm-drawer__toggle"
                    aria-expanded={expanded}
                    onClick={() => setDrawerSection(expanded ? null : menu.id)}
                  >
                    <span>
                      <MenuIcon size={18} aria-hidden="true" /> {menu.label}
                    </span>
                    <ChevronDown size={16} aria-hidden="true" className="hm-nav__chev" />
                  </button>
                  {expanded && <ul>{menu.items.map((item) => renderItem(item, "dark"))}</ul>}
                </div>
              );
            })}
            <button
              type="button"
              className="hm-drawer__plain"
              onClick={() => {
                setDrawer(false);
                scrollToSection("faq");
              }}
            >
              <HomeIcon size={18} aria-hidden="true" /> FAQ &amp; contact
            </button>
          </div>
          <div className="hm-drawer__foot">
            <button
              type="button"
              className="hm-btn hm-btn--block"
              onClick={() => choose({ page: "add-property" })}
            >
              <Plus size={16} aria-hidden="true" /> Post property — free
            </button>
            <button
              type="button"
              className="hm-btn hm-btn--block hm-btn--on-dark"
              onClick={() => {
                setDrawer(false);
                navigateTo("login");
              }}
            >
              Sign in
            </button>
          </div>
        </div>
      )}
    </nav>
  );
}
