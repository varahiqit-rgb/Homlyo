import { useRef, useState } from "react";
import { ArrowLeftRight, LogOut, Menu } from "lucide-react";

import { useAuth } from "../auth/AuthContext";
import useChatUnread from "../hooks/useChatUnread";
import { ADMIN_NAV } from "./nav";
import { BrandLogo } from "../components/ui/BrandMark";
import { APP_REVEAL, useReveal } from "../site/effects";

/**
 * Admin Dashboard chrome - separate from the user AppShell but built from
 * the same design-system classes, so it looks like part of HOMLYO.
 */
export default function AdminShell({ active, navigateTo, title, me, children }) {
  const { user, logout } = useAuth();
  const [drawer, setDrawer] = useState(false);
  // Support conversations with unread member messages (GET chat unread,
  // admin-only "support_waiting"), refreshed every 30 s.
  const { counts: chatCounts } = useChatUnread();
  const waiting = Number(chatCounts?.support_waiting) || 0;
  const contentRef = useRef(null);
  useReveal(contentRef, APP_REVEAL);

  const go = (key) => {
    setDrawer(false);
    navigateTo(key);
  };

  const handleLogout = async () => {
    await logout();
    navigateTo("home");
  };

  const initials = (user?.name || user?.email || "A").trim().charAt(0).toUpperCase();

  return (
    <div className="ap-shell adm-shell">
      {drawer && <div className="ap-side__scrim" onClick={() => setDrawer(false)} />}

      <aside className={`ap-side${drawer ? " is-open" : ""}`} aria-label="Admin navigation">
        <button
          className="ap-side__brand"
          style={{ background: "none", border: 0, cursor: "pointer", width: "100%", textAlign: "left" }}
          onClick={() => go("admin/dashboard")}
        >
          <BrandLogo size={28} />
          <span className="adm-brand__tag">Admin</span>
        </button>

        <nav className="ap-side__nav" aria-label="Admin">
          {ADMIN_NAV.map(({ key, label, icon: Icon, group, badge }) => (
            <div key={key} style={{ display: "contents" }}>
              {group && <p className="ap-side__group">{group}</p>}
              <button
                className={`ap-navitem${active === key ? " is-active" : ""}`}
                onClick={() => go(key)}
                aria-current={active === key ? "page" : undefined}
              >
                <Icon size={18} />
                {label}
                {badge === "chat" && waiting > 0 && (
                  <span className="ap-navitem__badge" aria-label={`${waiting} waiting for a reply`}>
                    {waiting > 9 ? "9+" : waiting}
                  </span>
                )}
              </button>
            </div>
          ))}
        </nav>

        <div className="ap-side__foot">
          <button className="ap-side__logout" onClick={() => go("dashboard")}>
            <ArrowLeftRight size={18} /> Back to HOMLYO app
          </button>
          <button className="ap-side__logout" onClick={handleLogout}>
            <LogOut size={18} /> Sign out
          </button>
        </div>
      </aside>

      <div className="ap-main">
        <header className="ap-topbar">
          <button className="ap-topbar__menu" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Menu size={20} />
          </button>
          <span className="ap-topbar__title">{title}</span>
          <span className="ap-topbar__spacer" />
          <span className="adm-topbar__role">{me?.is_superuser ? "Superuser" : "Administrator"}</span>
          <button className="ap-topbar__user" onClick={() => go("admin/settings")}>
            <span className="ap-avatar">{initials}</span>
            <span className="ap-topbar__uinfo">
              <strong>{user?.name || "Administrator"}</strong>
              <small>{user?.email}</small>
            </span>
          </button>
        </header>
        <main ref={contentRef} className="ap-content" id="main-content" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}
