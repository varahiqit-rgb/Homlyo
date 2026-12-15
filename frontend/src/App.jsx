import { lazy, Suspense, useEffect, useRef, useState } from "react";

import { AuthProvider, useAuth } from "./auth/AuthContext";
import RequireAuth, { RequireGuest } from "./components/common/ProtectedRoute";
import RequireAdmin from "./components/common/RequireAdmin";
import { consumeAdminRedirect } from "./utils/adminRedirect";
import { canAccessAdminPanel } from "./utils/auth";
import { consumePostLoginRedirect, setPostLoginRedirect } from "./hooks/useRequireAuth";
import { stashPendingQueryString } from "./utils/propertySearch";
import Loader from "./components/common/Loader";
// The two most common entry pages ship in the main bundle: lazy-loading
// them added a main.js -> page-chunk request waterfall and a loader flash,
// which measurably hurt LCP / CLS on mobile.
import Home from "./components/pages/Home/Home";
import Login from "./components/auth/Login/Login";
import CallProvider from "./components/chat/voice/CallProvider";

// ============================================================
// PAGES - route-based code splitting
//
// Every page is its own chunk, downloaded only when it is first shown, so
// the initial bundle carries just React, the auth layer and this router.
// The page for the current URL is requested immediately (see
// preloadPage below) and likely next pages are prefetched when the browser
// is idle, so navigation stays instant.
// ============================================================

const pageLoaders = new Map();
const lazyPage = (loader) => {
  const Component = lazy(loader);
  pageLoaders.set(Component, loader);
  return Component;
};

const Register = lazyPage(() => import("./components/auth/Register/Register"));
const VerifyOTP = lazyPage(() => import("./components/auth/VerifyOTP/VerifyOTP"));
const ForgotPassword = lazyPage(() => import("./components/auth/ForgotPassword/ForgotPassword"));
const ResetPassword = lazyPage(() => import("./components/auth/ResetPassword/ResetPassword"));
const Dashboard = lazyPage(() => import("./components/pages/Dashboard/Dashboard"));
const Properties = lazyPage(() => import("./components/pages/Properties/Properties"));
const PropertyDetails = lazyPage(() => import("./components/pages/PropertyDetails/PropertyDetails"));
const AddProperty = lazyPage(() => import("./components/pages/AddProperty/AddProperty"));
const Verification = lazyPage(() => import("./components/pages/Verification/Verification"));
const Inspections = lazyPage(() => import("./components/pages/Inspections/Inspections"));
const PropertySecurity = lazyPage(() => import("./components/pages/PropertySecurity/PropertySecurity"));
const SecurityPlans = lazyPage(() => import("./components/pages/SecurityPlans/SecurityPlans"));
const OrderReview = lazyPage(() => import("./components/pages/OrderReview/OrderReview"));
const SavedProperties = lazyPage(() => import("./components/pages/SavedProperties/SavedProperties"));
const Notifications = lazyPage(() => import("./components/pages/Notifications/Notifications"));
const Profile = lazyPage(() => import("./components/pages/Profile/Profile"));
const Orders = lazyPage(() => import("./components/pages/Orders/Orders"));
const Payments = lazyPage(() => import("./components/pages/Payments/Payments"));
const Payment = lazyPage(() => import("./components/pages/Payment/Payment"));
const PaymentSuccess = lazyPage(() => import("./components/pages/PaymentSuccess/PaymentSuccess"));
const Memberships = lazyPage(() => import("./components/pages/Memberships/Memberships"));
const MembershipPayment = lazyPage(() => import("./components/pages/Memberships/MembershipPayment"));
const StaffVisits = lazyPage(() => import("./components/pages/StaffVisits/StaffVisits"));
// HOMLYO-2 Phase 3 dashboard sections.
const Marketplace = lazyPage(() => import("./components/pages/Marketplace/Marketplace"));
const MyProperties = lazyPage(() => import("./components/pages/MyProperties/MyProperties"));
const Enquiries = lazyPage(() => import("./components/pages/Enquiries/Enquiries"));
const Settings = lazyPage(() => import("./components/pages/Settings/Settings"));
// HOMLYO-3 Live Chat.
const Messages = lazyPage(() => import("./components/pages/Messages/Messages"));
// HOMLYO platform: public site pages (each its own chunk) and member pages.
const SearchPage = lazyPage(() => import("./site/pages/SearchPage"));
const PropertyPage = lazyPage(() => import("./site/pages/PropertyPage"));
const site = (name) => () => import("./site/pages/ListPages").then((m) => ({ default: m[name] }));
const ComparePage = lazyPage(site("ComparePage"));
const RecentPage = lazyPage(site("RecentPage"));
const ProjectsPage = lazyPage(site("ProjectsPage"));
const ProfessionalPublicPage = lazyPage(site("ProfessionalPublicPage"));
const tools = (name) => () => import("./site/pages/ToolsPage").then((m) => ({ default: m[name] }));
const ToolsHub = lazyPage(tools("ToolsHub"));
const ToolPage = lazyPage(tools("ToolPage"));
const guides = (name) => () => import("./site/pages/GuidesPage").then((m) => ({ default: m[name] }));
const GuidesHub = lazyPage(guides("GuidesHub"));
const GuidePage = lazyPage(guides("GuidePage"));
const info = (name) => () => import("./site/pages/InfoPages").then((m) => ({ default: m[name] }));
const VerifyPage = lazyPage(info("VerifyPage"));
const SecurePage = lazyPage(info("SecurePage"));
const SupportPage = lazyPage(info("SupportPage"));
const NotFoundPage = lazyPage(info("NotFoundPage"));
const WhyPage = lazyPage(() => import("./site/pages/WhyHomlyo"));
const areas = (name) => () => import("./site/pages/AreaPages").then((m) => ({ default: m[name] }));
const AreasHub = lazyPage(areas("AreasHub"));
const AreaPage = lazyPage(areas("AreaPage"));
const InsightsPage = lazyPage(() => import("./site/member/InsightsPage"));
const member = (name) => () => import("./site/member/MemberPages").then((m) => ({ default: m[name] }));
const SavedSearchesPage = lazyPage(member("SavedSearchesPage"));
const SiteVisitsPage = lazyPage(member("SiteVisitsPage"));
const CallbacksPage = lazyPage(member("CallbacksPage"));
const ProfessionalPage = lazyPage(member("ProfessionalPage"));
// Floating chat: its own small chunk, never part of the entry bundle.
const ChatWidget = lazy(() => import("./components/chat/ChatWidget"));

// Admin Dashboard - a separate bundle. Deliberately NOT registered with
// lazyPage/pageLoaders, so it is never preloaded or idle-prefetched; it is
// only requested after <RequireAdmin> has confirmed the admin capability.
const AdminApp = lazy(() => import("./admin/AdminApp"));

// /admin/<section> routes. Page keys are "admin/<section>".
const ADMIN_SECTIONS = [
  "dashboard", "users", "properties", "verifications",
  "payments", "enquiries", "listing-enquiries", "chat", "reports", "settings",
  "professionals", "listing-reports", "callbacks",
];
const ADMIN_PAGES = new Set(ADMIN_SECTIONS.map((section) => `admin/${section}`));
const isAdminPage = (page) => ADMIN_PAGES.has(page);

import { applyPageMeta } from "./utils/pageMeta";
import "./App.css";

// Pages that never require a session.
const PUBLIC_PAGES = new Set([
  "home",
  // Public site: browsing, tools, guides and information need no account.
  "search", "projects", "compare", "recent", "tools", "guides", "verify", "secure", "support", "why-homlyo", "areas",
  "login",
  "register",
  "verify-otp",
  "forgot-password",
  "reset-password",
  // Shown for any URL the app doesn't know (instead of quietly opening Home).
  "not-found",
]);

// Pages a signed-in user should be bounced away from (to the dashboard).
// HOMLYO-2: "home" is deliberately NOT here - signed-in users can open the
// public homepage at "/" (its navbar shows Dashboard / profile / Logout).
// Post-login landing is unchanged: Login itself navigates to
// postLoginTarget(user) (guarded page -> admin -> dashboard).
const GUEST_ONLY_PAGES = new Set(["login", "register"]);

// Every page key rendered below. The URL path mirrors the key
// ("/dashboard", "/property-details", ...; "home" is "/") so refresh,
// back/forward and bookmarks work. A static host must rewrite unknown
// paths to index.html (see DEPLOYMENT.md).
const KNOWN_PAGES = new Set([
  ...PUBLIC_PAGES,
  "dashboard", "properties", "property-details", "add-property", "edit-property",
  "verification", "inspections", "security", "security-plans", "order-review",
  "saved-properties", "notifications", "profile", "orders", "payments", "payment",
  "payment-success", "memberships", "membership-payment", "staff-visits",
  "marketplace", "my-properties", "enquiries", "settings", "messages",
  "saved-searches", "site-visits", "callbacks", "professional", "insights",
]);

// Shareable detail routes: /property/12, /tools/price, /guides/buying,
// /professional/7. The page key is the path itself ("property/12"); the
// first segment picks the page and the second is its parameter. All are
// public ("professional" alone is the member's own profile page).
const PARAM_ROUTES = {
  property: /^\d{1,10}$/,
  professional: /^\d{1,10}$/,
  tools: /^[a-z][a-z-]{1,40}$/,
  area: /^[a-z0-9][a-z0-9-]{1,60}(_[a-z0-9][a-z0-9-]{0,60})?$/,
  guides: /^[a-z][a-z-]{1,40}$/,
};
const splitPage = (page) => {
  const [base, param = ""] = String(page || "").split("/");
  return { base, param };
};
const isParamPage = (page) => {
  const { base, param } = splitPage(page);
  return Boolean(param) && Boolean(PARAM_ROUTES[base]) && PARAM_ROUTES[base].test(param);
};
const isPublicPage = (page) => PUBLIC_PAGES.has(page) || isParamPage(page);

// Pages whose filters live in the URL query (?category=rent&...). A
// signed-out visitor opening one keeps the query for after sign-in.
const QUERY_PAGES = new Set(["properties", "marketplace", "search"]);

const NAV_PAYLOAD_KEY = "homlyo_nav_payload";

const pageFromLocation = () => {
  if (typeof window === "undefined") return "home";
  const path = window.location.pathname.replace(/\/+$/, "");
  if (path === "/admin" || path.startsWith("/admin/")) {
    const key = `admin/${path.split("/")[2] || "dashboard"}`;
    return isAdminPage(key) ? key : "admin/dashboard";
  }
  // The e-mailed reset link: /reset-password?token=... (older e-mails may
  // have used the site root with ?token=).
  if (path.endsWith("/reset-password") || (path === "" && window.location.search.includes("token="))) {
    return "reset-password";
  }
  const parts = path.split("/").filter(Boolean);
  if (parts.length === 2 && isParamPage(`${parts[0]}/${parts[1]}`)) return `${parts[0]}/${parts[1]}`;
  const key = parts.pop() || "home";
  if (parts.length === 0 && key === "home") return "home";
  return KNOWN_PAGES.has(key) && parts.length === 0 ? key : "not-found";
};

const pathForPage = (page) => (page === "home" ? "/" : `/${page}`);

const PAGE_COMPONENTS = {
  home: Home, login: Login, register: Register, "verify-otp": VerifyOTP,
  "forgot-password": ForgotPassword, "reset-password": ResetPassword,
  dashboard: Dashboard, properties: Properties, "property-details": PropertyDetails,
  "add-property": AddProperty, "edit-property": AddProperty, verification: Verification,
  inspections: Inspections, security: PropertySecurity, "security-plans": SecurityPlans,
  "order-review": OrderReview, "saved-properties": SavedProperties,
  notifications: Notifications, profile: Profile, orders: Orders, payments: Payments,
  payment: Payment, "payment-success": PaymentSuccess, memberships: Memberships,
  "membership-payment": MembershipPayment, "staff-visits": StaffVisits,
  marketplace: Marketplace, "my-properties": MyProperties, enquiries: Enquiries,
  settings: Settings, messages: Messages,
};

const PARAM_COMPONENTS = {
  property: PropertyPage, professional: ProfessionalPublicPage, tools: ToolPage, guides: GuidePage, area: AreaPage,
};
Object.assign(PAGE_COMPONENTS, {
  search: SearchPage, projects: ProjectsPage, compare: ComparePage, recent: RecentPage,
  tools: ToolsHub, guides: GuidesHub, verify: VerifyPage, secure: SecurePage, support: SupportPage, "why-homlyo": WhyPage, areas: AreasHub, insights: InsightsPage,
  "saved-searches": SavedSearchesPage, "site-visits": SiteVisitsPage, callbacks: CallbacksPage,
  professional: ProfessionalPage,
});

const preloadPage = (page) => {
  const component = isParamPage(page) ? PARAM_COMPONENTS[splitPage(page).base] : PAGE_COMPONENTS[page];
  const loader = pageLoaders.get(component);
  if (loader) loader().catch(() => {});
};

// Start fetching the chunk for the URL being opened right away, in
// parallel with React booting.
preloadPage(pageFromLocation());

// Where people usually go next from each page.
// Only in-app pages prefetch their neighbours. Public entry pages (home,
// login, register) don't: evaluating another chunk while they load showed
// up as main-thread blocking time on mobile, and Register's phone-number
// metadata chunk is large.
const LIKELY_NEXT = {
  dashboard: ["marketplace", "my-properties", "properties"],
  properties: ["property-details"],
  marketplace: ["property-details", "properties"],
  search: ["property"],
};

// Prefetch only after the page has fully loaded and the browser is idle,
// so it never competes with the current page's own resources.
const whenIdle = (fn) => {
  if (typeof window === "undefined") return;
  const idle = () =>
    "requestIdleCallback" in window ? window.requestIdleCallback(fn) : setTimeout(fn, 2000);
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
};

function AppShellRouter() {
  const { isAuthenticated, bootstrapped, user } = useAuth();

  // The initial page comes from the URL (deep links, refresh, bookmarks),
  // e.g.  /reset-password?token=...  or  /properties.
  const [currentPage, setCurrentPage] = useState(pageFromLocation);
  // Bumped on every navigation so a listing page opened again (e.g. from
  // the Marketplace's "More filters") remounts and reads its new URL query.
  const [navSeq, setNavSeq] = useState(0);
  // The query of the URL the app was opened with. Read now: a route guard
  // may replace the URL before the session check below runs.
  const openingQuery = useRef(
    typeof window !== "undefined" && QUERY_PAGES.has(currentPage) ? window.location.search : ""
  );

  /**
   * The whole app navigates by swapping this string. `navigateTo` also
   * accepts an optional payload (e.g. a property id) which is stashed in
   * sessionStorage so the target page can read it, and in the history
   * entry so Back restores it. Each navigation pushes a browser history
   * entry whose path mirrors the page key. A query may follow the key
   * ("properties?category=rent"); it is kept in the URL for the page.
   */
  const navigateTo = (target, payload) => {
    const [page, query = ""] = String(target).split("?");
    const hasPayload = payload !== undefined && payload !== null;
    if (hasPayload) {
      try {
        window.sessionStorage.setItem(NAV_PAYLOAD_KEY, JSON.stringify(payload));
      } catch {
        /* ignore */
      }
    }
    if (typeof window !== "undefined") {
      try {
        window.history.pushState(
          { page, payload: hasPayload ? payload : null },
          "",
          `${pathForPage(page)}${query ? `?${query}` : ""}`
        );
      } catch {
        /* ignore - e.g. sandboxed iframe */
      }
      window.scrollTo(0, 0);
    }
    inAppNavigation.current = true;
    setNavSeq((n) => n + 1);
    setCurrentPage(page);
  };

  // True once the visitor has moved around inside the app (not the URL the
  // tab was opened with), and whether a session existed before - used to
  // tell "clicked a members-only link" from "opened a link" or "signed out".
  const inAppNavigation = useRef(false);
  const hadSession = useRef(false);
  useEffect(() => {
    if (isAuthenticated) hadSession.current = true;
  }, [isAuthenticated]);

  // Back / forward buttons.
  useEffect(() => {
    const onPop = (event) => {
      const payload = event.state?.payload;
      if (payload !== undefined && payload !== null) {
        try {
          window.sessionStorage.setItem(NAV_PAYLOAD_KEY, JSON.stringify(payload));
        } catch {
          /* ignore */
        }
      }
      setCurrentPage(event.state?.page || pageFromLocation());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Keep the address bar in step with redirects (login bounce etc.)
  // without adding extra history entries.
  useEffect(() => {
    // reset-password keeps its own URL; not-found keeps the address the
    // visitor typed so they can see (and fix) it.
    if (typeof window === "undefined" || currentPage === "reset-password" || currentPage === "not-found") return;
    const wanted = pathForPage(currentPage);
    if (window.location.pathname !== wanted) {
      try {
        window.history.replaceState(
          { ...(window.history.state || {}), page: currentPage },
          "",
          wanted
        );
      } catch {
        /* ignore */
      }
    }
  }, [currentPage]);

  // Keep the rendered page consistent with the confirmed session. A user
  // who was bounced to login from a gated action (see useRequireAuth) is
  // sent back to that intended page instead of the dashboard default.
  useEffect(() => {
    if (!bootstrapped) return;
    if (isAuthenticated && GUEST_ONLY_PAGES.has(currentPage)) {
      const redirectTo = consumePostLoginRedirect();
      setCurrentPage(redirectTo || "dashboard");
    } else if (
      !isAuthenticated &&
      !isPublicPage(currentPage) &&
      // Admin pages: <RequireAdmin> sends the visitor to login instead and
      // remembers the admin URL for afterwards.
      !isAdminPage(currentPage)
    ) {
      // A shared Finder / Marketplace link: keep its filters and open it
      // again right after sign-in (Login honours the post-login redirect).
      const signedOut = hadSession.current;
      hadSession.current = false;
      if (QUERY_PAGES.has(currentPage) && openingQuery.current.length > 1) {
        stashPendingQueryString(openingQuery.current);
        setPostLoginRedirect(currentPage);
      } else if (!signedOut) {
        // Opened a members-only link (or clicked one) while signed out:
        // land back on it right after sign-in.
        setPostLoginRedirect(currentPage);
      }
      openingQuery.current = "";
      // A click on a members-only link goes straight to sign in. A link
      // the tab was opened with, or the page left behind by signing out,
      // falls back to the homepage as before.
      setCurrentPage(inAppNavigation.current && !signedOut ? "login" : "home");
    }
  }, [bootstrapped, isAuthenticated, currentPage]);

  // Back to the requested admin page after signing in (Login lands on
  // "dashboard"). Only honoured when the server says this user is an admin.
  useEffect(() => {
    if (!bootstrapped || !isAuthenticated || currentPage !== "dashboard") return;
    const target = consumeAdminRedirect();
    if (target && isAdminPage(target) && canAccessAdminPanel(user)) {
      setCurrentPage(target);
    }
  }, [bootstrapped, isAuthenticated, currentPage, user]);

  useEffect(() => {
    whenIdle(() => (LIKELY_NEXT[currentPage] || []).forEach((p) => (p === "property" ? preloadPage("property/1") : preloadPage(p))));
  }, [currentPage]);

  // Page title (announced by screen readers), robots and canonical.
  useEffect(() => {
    applyPageMeta(currentPage);
  }, [currentPage]);

  const guarded = (node) => (
    // The session redirect is decided above (sign in or home), not by the guard.
    <RequireAuth navigateTo={navigateTo} redirectTo={null}>{node}</RequireAuth>
  );

  // Voice calls (and their incoming-call alert) on every page once signed in.
  return (
    <CallProvider enabled={bootstrapped && isAuthenticated}>
    <SkipLink />
    <Suspense fallback={<Loader />}>
      {currentPage === "home" && <Home navigateTo={navigateTo} />}

      {/* Public site */}
      {currentPage === "search" && <SearchPage key={navSeq} navigateTo={navigateTo} />}
      {currentPage === "projects" && <ProjectsPage navigateTo={navigateTo} />}
      {currentPage === "compare" && <ComparePage navigateTo={navigateTo} />}
      {currentPage === "recent" && <RecentPage navigateTo={navigateTo} />}
      {currentPage === "tools" && <ToolsHub navigateTo={navigateTo} />}
      {currentPage === "guides" && <GuidesHub navigateTo={navigateTo} />}
      {currentPage === "verify" && <VerifyPage navigateTo={navigateTo} />}
      {currentPage === "secure" && <SecurePage navigateTo={navigateTo} />}
      {currentPage === "support" && <SupportPage navigateTo={navigateTo} />}
      {currentPage === "why-homlyo" && <WhyPage navigateTo={navigateTo} />}
      {currentPage === "not-found" && <NotFoundPage navigateTo={navigateTo} />}
      {currentPage === "areas" && <AreasHub navigateTo={navigateTo} />}
      {isParamPage(currentPage) && <ParamPage page={currentPage} navigateTo={navigateTo} />}

      {/* Member services */}
      {currentPage === "saved-searches" && guarded(<SavedSearchesPage navigateTo={navigateTo} />)}
      {currentPage === "site-visits" && guarded(<SiteVisitsPage navigateTo={navigateTo} />)}
      {currentPage === "callbacks" && guarded(<CallbacksPage navigateTo={navigateTo} />)}
      {currentPage === "professional" && guarded(<ProfessionalPage navigateTo={navigateTo} />)}
      {currentPage === "insights" && guarded(<InsightsPage navigateTo={navigateTo} />)}

      {currentPage === "login" && (
        <RequireGuest navigateTo={navigateTo}>
          <Login navigateTo={navigateTo} />
        </RequireGuest>
      )}
      {currentPage === "register" && (
        <RequireGuest navigateTo={navigateTo}>
          <Register navigateTo={navigateTo} />
        </RequireGuest>
      )}
      {currentPage === "verify-otp" && <VerifyOTP navigateTo={navigateTo} />}
      {currentPage === "forgot-password" && <ForgotPassword navigateTo={navigateTo} />}
      {currentPage === "reset-password" && <ResetPassword navigateTo={navigateTo} />}

      {currentPage === "dashboard" && guarded(<Dashboard navigateTo={navigateTo} />)}
      {currentPage === "properties" && guarded(<Properties key={navSeq} navigateTo={navigateTo} />)}
      {currentPage === "marketplace" && guarded(<Marketplace key={navSeq} navigateTo={navigateTo} />)}
      {currentPage === "my-properties" && guarded(<MyProperties navigateTo={navigateTo} />)}
      {currentPage === "enquiries" && guarded(<Enquiries navigateTo={navigateTo} />)}
      {currentPage === "settings" && guarded(<Settings navigateTo={navigateTo} />)}
      {currentPage === "messages" && guarded(<Messages navigateTo={navigateTo} />)}
      {currentPage === "property-details" && guarded(<PropertyDetails navigateTo={navigateTo} />)}
      {currentPage === "add-property" && guarded(<AddProperty navigateTo={navigateTo} mode="create" />)}
      {currentPage === "edit-property" && guarded(<AddProperty navigateTo={navigateTo} mode="edit" />)}
      {currentPage === "verification" && guarded(<Verification navigateTo={navigateTo} />)}
      {currentPage === "inspections" && guarded(<Inspections navigateTo={navigateTo} />)}
      {currentPage === "security" && guarded(<PropertySecurity navigateTo={navigateTo} />)}
      {currentPage === "security-plans" && guarded(<SecurityPlans navigateTo={navigateTo} />)}
      {currentPage === "order-review" && guarded(<OrderReview navigateTo={navigateTo} />)}
      {currentPage === "saved-properties" && guarded(<SavedProperties navigateTo={navigateTo} />)}
      {currentPage === "notifications" && guarded(<Notifications navigateTo={navigateTo} />)}
      {currentPage === "profile" && guarded(<Profile navigateTo={navigateTo} />)}
      {currentPage === "orders" && guarded(<Orders navigateTo={navigateTo} />)}
      {currentPage === "payments" && guarded(<Payments navigateTo={navigateTo} />)}
      {currentPage === "payment" && guarded(<Payment navigateTo={navigateTo} />)}
      {currentPage === "payment-success" && guarded(<PaymentSuccess navigateTo={navigateTo} />)}
      {currentPage === "memberships" && guarded(<Memberships navigateTo={navigateTo} />)}
      {currentPage === "membership-payment" && guarded(<MembershipPayment navigateTo={navigateTo} />)}
      {currentPage === "staff-visits" && guarded(<StaffVisits navigateTo={navigateTo} />)}

      {isAdminPage(currentPage) && (
        <RequireAdmin navigateTo={navigateTo} page={currentPage}>
          <AdminApp page={currentPage} navigateTo={navigateTo} />
        </RequireAdmin>
      )}
    </Suspense>
    {showChatWidget(currentPage) && (
      <Suspense fallback={null}>
        <ChatWidget navigateTo={navigateTo} />
      </Suspense>
    )}
    </CallProvider>
  );
}

/** /property/<id>, /professional/<id>, /tools/<slug>, /guides/<slug>. */
function ParamPage({ page, navigateTo }) {
  const { base, param } = splitPage(page);
  const Component = PARAM_COMPONENTS[base];
  if (base === "property" || base === "professional") return <Component key={page} id={param} navigateTo={navigateTo} />;
  return <Component key={page} slug={param} navigateTo={navigateTo} />;
}

// The floating Live Chat appears on the homepage and every member page.
// Not on sign-in screens, the Messages page itself (same conversations,
// full size) or the admin panel (staff answer in its Support inbox).
const NO_CHAT_WIDGET = new Set([
  "login", "register", "verify-otp", "forgot-password", "reset-password", "messages",
]);
const showChatWidget = (page) => !NO_CHAT_WIDGET.has(page) && !isAdminPage(page);

// First focusable element on every page: lets keyboard and screen-reader
// users jump past the navigation. Every layout (Home, auth screens, app and
// admin shells) marks its content <main id="main-content" tabIndex={-1}>.
// Focus is moved directly - a "#main-content" hash would be read by the
// router as a navigation.
function SkipLink() {
  return (
    <a
      className="hm-skip-link"
      href="#main-content"
      onClick={(e) => {
        const target = document.getElementById("main-content");
        if (!target) return;
        e.preventDefault();
        target.focus();
        target.scrollIntoView?.({ block: "start" });
      }}
    >
      Skip to main content
    </a>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppShellRouter />
    </AuthProvider>
  );
}

export default App;
