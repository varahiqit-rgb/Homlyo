import { useEffect, useRef, useState } from "react";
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
  X,
  House,
  Home as HomeIcon,
  Inbox,
  MessagesSquare,
  BellRing,
  CalendarDays,
  PhoneCall,
  Briefcase,
  Settings as SettingsIcon,
  Calculator,
  BookOpen,
  BarChart3,
} from "lucide-react";

import { useAuth } from "../../auth/AuthContext";
import { getNotifications } from "../../api/notificationApi";
import { getEnquiryCounts } from "../../api/propertyApi";
import useChatUnread from "../../hooks/useChatUnread";
import { SERVICE_NAMES_SHORT } from "../../constants/serviceNames";
import { canAccessAdminPanel, canManageAssessments } from "../../utils/auth";
import BrandMark, { BrandLogo } from "./BrandMark";
import { APP_REVEAL, useReveal } from "../../site/effects";

/**
 * Authenticated app chrome: midnight sidebar grouped by service
 * (Discover · My listings · Verify · Secure · Account), sticky top header
 * and, on phones, a bottom tab bar. Wraps every inner page so the product
 * feels like one app.
 *
 * - `active`     : current page key, used to highlight the nav item
 * - `navigateTo` : the app's page switcher
 * - `title`      : shown in the top header
 *
 * Auth state (user, logout) comes from AuthContext - this component never
 * touches tokens directly, so it can't weaken the auth flow. Every key is
 * an existing page; the staff and admin entries use the same server
 * capability checks as before (the API enforces them regardless).
 */
const NAV = [
  { key: "home", label: "Home", icon: HomeIcon },
  { key: "dashboard", label: "Overview", icon: LayoutDashboard },
  { key: "marketplace", label: SERVICE_NAMES_SHORT.MARKETPLACE, icon: Building2, group: "Discover", tone: "discover" },
  { key: "saved-properties", label: "Saved properties", icon: Bookmark },
  { key: "saved-searches", label: "Saved searches & alerts", icon: BellRing },
  { key: "site-visits", label: "Site visits", icon: CalendarDays },
  { key: "tools", label: "Calculators", icon: Calculator },
  { key: "guides", label: "Guides", icon: BookOpen },
  { key: "my-properties", label: "My properties", icon: House, group: "Sell & rent out", tone: "neutral" },
  { key: "add-property", label: "List a property", icon: Plus },
  { key: "insights", label: "Listing insights", icon: BarChart3 },
  { key: "enquiries", label: "Enquiries", icon: Inbox },
  { key: "professional", label: "Agent / builder profile", icon: Briefcase },
  { key: "verification", label: "Property Verification", icon: BadgeCheck, group: "Verify", tone: "verify" },
  { key: "security", label: "Property Protection", icon: ShieldHalf, group: "Secure", tone: "secure" },
  { key: "security-plans", label: "Protection plans", icon: ShieldCheck },
  { key: "inspections", label: "Inspections", icon: ClipboardCheck },
  { key: "messages", label: "Messages & support", icon: MessagesSquare, group: "Help", tone: "neutral" },
  { key: "callbacks", label: "Callback requests", icon: PhoneCall },
  { key: "notifications", label: "Notifications", icon: Bell },
  { key: "memberships", label: "Memberships", icon: Crown, group: "Account", tone: "neutral" },
  { key: "orders", label: "Orders", icon: ShoppingBag },
  { key: "payments", label: "Payments & receipts", icon: CreditCard },
  { key: "profile", label: "Profile", icon: UserRound },
  { key: "settings", label: "Settings", icon: SettingsIcon },
  // Back office - only shown when /me reports the capability.
  { key: "staff-visits", label: "Protection visits", icon: CalendarCheck, group: "Security team",
    tone: "neutral", visible: canManageAssessments },
  // Separate Admin Dashboard (/admin/...). Shown only for the server's
  // `can_access_admin_panel` flag; the admin API enforces it on every request.
  { key: "admin/dashboard", label: "Admin panel", icon: UserCog, group: "Administration",
    tone: "neutral", visible: canAccessAdminPanel },
];

// Phone bottom tab bar - the five most used destinations.
const TABS = [
  { key: "dashboard", label: "Overview", icon: LayoutDashboard },
  { key: "search", label: "Search", icon: Search },
  { key: "saved-properties", label: "Saved", icon: Bookmark },
  { key: "messages", label: "Messages", icon: MessagesSquare },
  { key: "profile", label: "Account", icon: UserRound },
];

export default function AppShell({ active, navigateTo, title, children }) {
  const { user, logout } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const contentRef = useRef(null);
  useReveal(contentRef, APP_REVEAL);
  const [unread, setUnread] = useState(0);
  const [newEnquiries, setNewEnquiries] = useState(0);
  const { counts: chatCounts } = useChatUnread();
  const chatUnread = Number(chatCounts?.messages) || 0;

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
      try {
        const counts = await getEnquiryCounts();
        if (!cancelled) setNewEnquiries(Number(counts?.received_new) || 0);
      } catch {
        /* ignore - badge is non-essential */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  // Drawer (small screens): Esc closes it, the page behind is locked,
  // focus moves to the close button and returns to the menu button.
  const menuBtnRef = useRef(null);
  const closeBtnRef = useRef(null);
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => e.key === "Escape" && setDrawer(false);
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("ap-noscroll");
    closeBtnRef.current?.focus();
    const back = menuBtnRef.current;
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("ap-noscroll");
      if (back && back.isConnected) back.focus();
    };
  }, [drawer]);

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

  const unreadLabel = unread > 9 ? "9+" : unread;

  return (
    <div className="ap-shell">
      {drawer && (
        <div className="ap-side__scrim" aria-hidden="true" onClick={() => setDrawer(false)} />
      )}

      {/* ---------------- Sidebar ---------------- */}
      <aside id="app-sidebar" className={`ap-side${drawer ? " is-open" : ""}`}>
        <div className="ap-side__top">
          <button
            type="button"
            className="ap-side__brand"
            onClick={() => go("dashboard")}
            aria-label="HOMLYO - Overview"
          >
            <BrandLogo size={30} />
          </button>
          <button
            type="button"
            ref={closeBtnRef}
            className="ap-side__close"
            aria-label="Close menu"
            onClick={() => setDrawer(false)}
          >
            <X size={20} />
          </button>
        </div>

        <nav className="ap-side__nav" aria-label="Main">
          {NAV.filter((item) => !item.visible || item.visible(user)).map(
            ({ key, label, icon: Icon, group, tone }) => (
              <div key={key} style={{ display: "contents" }}>
                {group && <p className={`ap-side__group is-${tone}`}>{group}</p>}
                <button
                  type="button"
                  className={`ap-navitem${active === key ? " is-active" : ""}`}
                  onClick={() => go(key)}
                  aria-current={active === key ? "page" : undefined}
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                  {key === "notifications" && unread > 0 && (
                    <span className="ap-navitem__badge" aria-label={`${unread} unread`}>{unreadLabel}</span>
                  )}
                  {key === "messages" && chatUnread > 0 && (
                    <span className="ap-navitem__badge" aria-label={`${chatUnread} new`}>{chatUnread > 9 ? "9+" : chatUnread}</span>
                  )}
                  {key === "enquiries" && newEnquiries > 0 && (
                    <span className="ap-navitem__badge" aria-label={`${newEnquiries} new`}>{newEnquiries > 9 ? "9+" : newEnquiries}</span>
                  )}
                </button>
              </div>
            )
          )}
        </nav>

        <div className="ap-side__foot">
          <button type="button" className="ap-side__logout" onClick={handleLogout}>
            <LogOut size={18} aria-hidden="true" /> Sign out
          </button>
        </div>
      </aside>

      {/* ---------------- Main column ---------------- */}
      <div className="ap-main">
        <header className="ap-topbar">
          <button
            type="button"
            ref={menuBtnRef}
            className="ap-topbar__menu"
            aria-label="Open menu"
            aria-expanded={drawer}
            aria-controls="app-sidebar"
            onClick={() => setDrawer(true)}
          >
            <Menu size={20} />
          </button>
          <span className="ap-topbar__mark" aria-hidden="true">
            <BrandMark size={26} />
          </span>

          <span className="ap-topbar__title">{title}</span>
          <span className="ap-topbar__spacer" />

          <button
            type="button"
            className="ap-topbar__icon"
            aria-label="Search"
            onClick={() => go("search")}
          >
            <Search size={18} />
          </button>
          <button
            type="button"
            className="ap-topbar__icon"
            aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
            onClick={() => go("notifications")}
          >
            <Bell size={18} />
            {unread > 0 && <span className="ap-dot" />}
          </button>

          <button type="button" className="ap-topbar__user" onClick={() => go("profile")}>
            <span className="ap-avatar">{initials}</span>
            <span className="ap-topbar__uinfo">
              <strong>{user?.name || "My account"}</strong>
              <small>{user?.email}</small>
            </span>
          </button>
        </header>

        <main ref={contentRef} className="ap-content" id="main-content" tabIndex={-1}>{children}</main>
      </div>

      {/* ---------------- Phone tab bar ---------------- */}
      <nav className="ap-tabbar" aria-label="Quick">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            className={`ap-tab${active === key ? " is-active" : ""}`}
            onClick={() => go(key)}
            aria-current={active === key ? "page" : undefined}
          >
            <span className="ap-tab__icon">
              <Icon size={20} aria-hidden="true" />
              {key === "notifications" && unread > 0 && <span className="ap-dot" />}
            </span>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
