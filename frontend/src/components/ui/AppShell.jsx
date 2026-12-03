import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Building2,
  BadgeCheck,
  ShieldCheck,
  ShieldHalf,
  ShoppingBag,
  CreditCard,
  ClipboardCheck,
  Bell,
  UserRound,
  Plus,
  LogOut,
  Menu,
  Search,
  Crown,
  Bookmark,
  CalendarCheck,
  UserCog,
} from "lucide-react";

import { useAuth } from "../../auth/AuthContext";
import { getNotifications } from "../../api/notificationApi";
import { SERVICE_NAMES_SHORT } from "../../constants/serviceNames";
import { canAccessAdminPanel, canManageAssessments } from "../../utils/auth";

/**
 * Authenticated app chrome: fixed sidebar navigation + sticky top header.
 * Wraps every inner page so the product feels like one app.
 *
 * - `active`     : current page key, used to highlight the nav item
 * - `navigateTo` : the app's page switcher
 * - `title`      : shown in the top header
 *
 * Auth state (user, logout) comes from AuthContext - this component never
 * touches tokens directly, so it can't weaken the auth flow.
 */
// Sidebar navigation. Keys match the page keys handled in App.jsx.
// The three services - Property Marketplace, Property Verification,
// Property Protection - are grouped together and kept visually distinct.
const NAV = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "properties", label: SERVICE_NAMES_SHORT.MARKETPLACE, icon: Building2, group: "Services" },
  { key: "add-property", label: "Add Property", icon: Plus },
  { key: "saved-properties", label: "Saved Properties", icon: Bookmark },
  { key: "verification", label: "Property Verification", icon: BadgeCheck },
  { key: "security", label: "Property Protection", icon: ShieldHalf },
  { key: "security-plans", label: "Protection Plans", icon: ShieldCheck },
  { key: "memberships", label: "Memberships", icon: Crown, group: "Account" },
  { key: "orders", label: "Orders", icon: ShoppingBag },
  { key: "payments", label: "Payments", icon: CreditCard },
  { key: "inspections", label: "Inspections", icon: ClipboardCheck },
  { key: "notifications", label: "Notifications", icon: Bell },
  { key: "profile", label: "Profile", icon: UserRound },
  // Back office - only shown when /me reports the capability (the API
  // enforces it regardless).
  { key: "staff-visits", label: "Protection Visits", icon: CalendarCheck, group: "Security team",
    visible: canManageAssessments },
  // Separate Admin Dashboard (/admin/...). Shown only for the server's
  // `can_access_admin_panel` flag; the admin API enforces it on every request.
  { key: "admin/dashboard", label: "Admin panel", icon: UserCog, group: "Administration",
    visible: canAccessAdminPanel },
];

export default function AppShell({ active, navigateTo, title, children }) {
  const { user, logout } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const [unread, setUnread] = useState(0);

  // Best-effort unread badge. Failure here must never break the page.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await getNotifications();
        const list = Array.isArray(data) ? data : data?.results || [];
        if (!cancelled) {
          setUnread(list.filter((n) => !(n.is_read ?? n.read)).length);
        }
      } catch {
        /* ignore - badge is non-essential */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  const go = (key) => {
    setDrawer(false);
    navigateTo(key);
  };

  const handleLogout = async () => {
    // Revokes the refresh token server-side + clears all local auth data.
    await logout();
    navigateTo("home");
  };

  const initials = (user?.name || user?.email || "U")
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <div className="ap-shell">
      {drawer && (
        <div className="ap-side__scrim" onClick={() => setDrawer(false)} />
      )}

      {/* ---------------- Sidebar ---------------- */}
      <aside className={`ap-side${drawer ? " is-open" : ""}`}>
        <button
          className="ap-side__brand"
          style={{ background: "none", border: 0, cursor: "pointer", width: "100%", textAlign: "left" }}
          onClick={() => go("dashboard")}
        >
          <span className="hm-brand__mark">H</span> HOMLYO
        </button>

        <nav className="ap-side__nav" aria-label="Main">
          {NAV.filter((item) => !item.visible || item.visible(user)).map(({ key, label, icon: Icon, group }) => (
            <div key={key} style={{ display: "contents" }}>
              {group && <p className="ap-side__group">{group}</p>}
              <button
                className={`ap-navitem${active === key ? " is-active" : ""}`}
                onClick={() => go(key)}
                aria-current={active === key ? "page" : undefined}
              >
                <Icon size={18} />
                {label}
                {key === "notifications" && unread > 0 && (
                  <span className="ap-navitem__badge">{unread > 9 ? "9+" : unread}</span>
                )}
              </button>
            </div>
          ))}
        </nav>

        <div className="ap-side__foot">
          <button className="ap-side__logout" onClick={handleLogout}>
            <LogOut size={18} /> Sign out
          </button>
        </div>
      </aside>

      {/* ---------------- Main column ---------------- */}
      <div className="ap-main">
        <header className="ap-topbar">
          <button
            className="ap-topbar__menu"
            aria-label="Open menu"
            onClick={() => setDrawer(true)}
          >
            <Menu size={20} />
          </button>

          <span className="ap-topbar__title">{title}</span>
          <span className="ap-topbar__spacer" />

          <button
            className="ap-topbar__icon"
            aria-label="Search"
            onClick={() => go("properties")}
          >
            <Search size={18} />
          </button>
          <button
            className="ap-topbar__icon"
            aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
            onClick={() => go("notifications")}
          >
            <Bell size={18} />
            {unread > 0 && <span className="ap-dot" />}
          </button>

          <button className="ap-topbar__user" onClick={() => go("profile")}>
            <span className="ap-avatar">{initials}</span>
            <span className="ap-topbar__uinfo">
              <strong>{user?.name || "My account"}</strong>
              <small>{user?.email}</small>
            </span>
          </button>
        </header>

        <main className="ap-content" id="main-content" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}
