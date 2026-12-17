import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, LayoutDashboard, LogIn, LogOut, Plus, X } from "lucide-react";

import { BrandLogo } from "../components/ui/BrandMark";
import { MEGA_MENU } from "./navigation";

export const SITE_DRAWER_ID = "site-drawer";
const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

/**
 * Mobile navigation drawer for the public site.
 *
 * Rendered through a portal straight into <body>. It used to live inside
 * the sticky header, whose backdrop-filter makes the header the containing
 * block for `position: fixed` children: the "full-screen" drawer was
 * clipped to the 68px header bar and its links spilled over the page.
 *
 * Layer: overlay (click closes) + a panel sliding in from the right.
 * While open: page scrolling is locked, focus moves into the panel and
 * Tab stays inside it; on close focus returns to the menu button.
 * Esc / overlay / close button / any link closes it (owner: SiteHeader).
 */
export default function SiteDrawer({ state, onClose, go, user, isAuthenticated, onSignOut, returnFocusRef }) {
  const panelRef = useRef(null);
  const open = state !== "closed";

  // Lock the page behind the drawer (and keep its width steady when a
  // desktop scrollbar disappears). Layout effect: applied and released in
  // the same commit that shows / removes the drawer.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const root = document.documentElement;
    const gap = window.innerWidth - root.clientWidth;
    document.body.classList.add("st-noscroll");
    root.classList.add("st-noscroll");
    if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    return () => {
      document.body.classList.remove("st-noscroll");
      root.classList.remove("st-noscroll");
      document.body.style.paddingRight = "";
    };
  }, [open]);

  // Focus: into the panel on open, back to the menu button on close (layout
  // effect: focus has moved by the time the drawer is gone).
  useLayoutEffect(() => {
    if (!open) return undefined;
    const back = returnFocusRef?.current;
    panelRef.current?.querySelector("[data-drawer-close]")?.focus();
    return () => {
      if (back && back.isConnected) back.focus();
    };
  }, [open, returnFocusRef]);

  if (!open || typeof document === "undefined") return null;

  // Keep Tab / Shift+Tab inside the panel.
  const trap = (e) => {
    if (e.key !== "Tab") return;
    const items = [...panelRef.current.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const firstName = (user?.name || "").trim().split(/\s+/)[0];

  return createPortal(
    <div className={`st-drawer-layer${state === "closing" ? " is-closing" : ""}`} data-testid="site-drawer-layer">
      <div className="st-drawer-scrim" aria-hidden="true" onClick={onClose} data-testid="site-drawer-scrim" />
      <div
        ref={panelRef}
        id={SITE_DRAWER_ID}
        className="st-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Site menu"
        onKeyDown={trap}
      >
        <div className="st-drawer__head">
          <button type="button" className="st-brand" onClick={() => go("home")} aria-label="HOMLYO home">
            <BrandLogo size={28} />
          </button>
          <button type="button" className="st-iconbtn" aria-label="Close menu" data-drawer-close onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <nav className="st-drawer__body" aria-label="Site sections">
          {MEGA_MENU.map((menu) => (
            <details key={menu.key} className={`st-acc st-acc--${menu.tone}`}>
              <summary>
                <span>{menu.label}</span>
                <ChevronDown size={18} aria-hidden="true" className="st-acc__chev" />
              </summary>
              <div className="st-acc__panel">
                {menu.cta && (
                  <button type="button" className="st-acc__cta" onClick={() => go(menu.cta.to)}>
                    {menu.cta.label} →
                  </button>
                )}
                {menu.columns.map((col) => (
                  <div key={col.title} className="st-acc__col">
                    <p className="st-mega__title">{col.title}</p>
                    {col.links.map((l) => (
                      <button type="button" key={l.label} onClick={() => go(l.to)}>
                        <span>{l.label}</span>
                        {l.hint && <small>{l.hint}</small>}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          ))}
          <button type="button" className="st-acc__link" onClick={() => go("why-homlyo")}>Why HOMLYO</button>
          <button type="button" className="st-acc__link" onClick={() => go("add-property")}>
            <Plus size={17} aria-hidden="true" /> List a property
          </button>
        </nav>

        <div className="st-drawer__foot">
          {isAuthenticated ? (
            <>
              <p className="st-drawer__who">
                <span className="st-drawer__avatar" aria-hidden="true">{(firstName || user?.email || "U").charAt(0).toUpperCase()}</span>
                <span>Signed in{firstName ? ` as ${firstName}` : ""}</span>
              </p>
              <button type="button" className="st-btn st-btn--ink st-btn--block" onClick={() => go("dashboard")}>
                <LayoutDashboard size={16} aria-hidden="true" /> Go to my dashboard
              </button>
              <button type="button" className="st-btn st-btn--ghost st-btn--block" onClick={onSignOut}>
                <LogOut size={16} aria-hidden="true" /> Sign out
              </button>
            </>
          ) : (
            <>
              <button type="button" className="st-btn st-btn--violet st-btn--block" onClick={() => go("register")}>
                Create a free account
              </button>
              <button type="button" className="st-btn st-btn--ghost st-btn--block" onClick={() => go("login")}>
                <LogIn size={16} aria-hidden="true" /> Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
