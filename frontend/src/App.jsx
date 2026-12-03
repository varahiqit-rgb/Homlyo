import { lazy, Suspense, useEffect, useState } from "react";

import { AuthProvider, useAuth } from "./auth/AuthContext";
import RequireAuth, { RequireGuest } from "./components/common/ProtectedRoute";
import RequireAdmin from "./components/common/RequireAdmin";
import { consumeAdminRedirect } from "./utils/adminRedirect";
import { canAccessAdminPanel } from "./utils/auth";
import { consumePostLoginRedirect } from "./hooks/useRequireAuth";
import Loader from "./components/common/Loader";
// The two most common entry pages ship in the main bundle: lazy-loading
// them added a main.js -> page-chunk request waterfall and a loader flash,
// which measurably hurt LCP / CLS on mobile.
import Home from "./components/pages/Home/Home";
import Login from "./components/auth/Login/Login";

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

// Admin Dashboard - a separate bundle. Deliberately NOT registered with
// lazyPage/pageLoaders, so it is never preloaded or idle-prefetched; it is
// only requested after <RequireAdmin> has confirmed the admin capability.
const AdminApp = lazy(() => import("./admin/AdminApp"));

// /admin/<section> routes. Page keys are "admin/<section>".
const ADMIN_SECTIONS = [
  "dashboard", "users", "properties", "verifications",
  "payments", "enquiries", "reports", "settings",
];
const ADMIN_PAGES = new Set(ADMIN_SECTIONS.map((section) => `admin/${section}`));
const isAdminPage = (page) => ADMIN_PAGES.has(page);

import { applyPageMeta } from "./utils/pageMeta";
import "./App.css";

// Pages that never require a session.
const PUBLIC_PAGES = new Set([
  "home",
  "login",
  "register",
  "verify-otp",
  "forgot-password",
  "reset-password",
]);

// Pages a signed-in user should be bounced away from (to the dashboard).
const GUEST_ONLY_PAGES = new Set(["home", "login", "register"]);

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
]);

const NAV_PAYLOAD_KEY = "homlyo_nav_payload";

const pageFromLocation = () => {
  if (typeof window === "undefined") return "home";
  const path = window.location.pathname.replace(/\/+$/, "");
  if (path === "/admin" || path.startsWith("/admin/")) {
    const key = `admin/${path.split("/")[2] || "dashboard"}`;
    return isAdminPage(key) ? key : "admin/dashboard";
  }
  if (path.endsWith("/reset-password") || window.location.search.includes("token=")) {
    return "reset-password";
  }
  const key = path.split("/").pop() || "home";
  return KNOWN_PAGES.has(key) ? key : "home";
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
};

const preloadPage = (page) => {
  const loader = pageLoaders.get(PAGE_COMPONENTS[page]);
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
  dashboard: ["properties", "profile"],
  properties: ["property-details"],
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

  /**
   * The whole app navigates by swapping this string. `navigateTo` also
   * accepts an optional payload (e.g. a property id) which is stashed in
   * sessionStorage so the target page can read it, and in the history
   * entry so Back restores it. Each navigation pushes a browser history
   * entry whose path mirrors the page key.
   */
  const navigateTo = (page, payload) => {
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
          pathForPage(page)
        );
      } catch {
        /* ignore - e.g. sandboxed iframe */
      }
      window.scrollTo(0, 0);
    }
    setCurrentPage(page);
  };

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
    if (typeof window === "undefined" || currentPage === "reset-password") return;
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
      !PUBLIC_PAGES.has(currentPage) &&
      // Admin pages: <RequireAdmin> sends the visitor to login instead and
      // remembers the admin URL for afterwards.
      !isAdminPage(currentPage)
    ) {
      setCurrentPage("home");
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
    whenIdle(() => (LIKELY_NEXT[currentPage] || []).forEach(preloadPage));
  }, [currentPage]);

  // Page title (announced by screen readers), robots and canonical.
  useEffect(() => {
    applyPageMeta(currentPage);
  }, [currentPage]);

  const guarded = (node) => (
    <RequireAuth navigateTo={navigateTo}>{node}</RequireAuth>
  );

  return (
    <>
    <SkipLink />
    <Suspense fallback={<Loader />}>
      {currentPage === "home" && <Home navigateTo={navigateTo} />}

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
      {currentPage === "properties" && guarded(<Properties navigateTo={navigateTo} />)}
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
    </>
  );
}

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
