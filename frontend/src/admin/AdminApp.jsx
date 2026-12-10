// ============================================================
// HOMLYO Admin Dashboard - entry of the separate admin bundle
//
// Only reached after <RequireAdmin> (main bundle) accepted the server's
// `can_access_admin_panel` flag. Here the server is asked AGAIN on every admin
// page change (GET /api/admin/me/), so a demotion, deactivation or expired
// session takes effect without a reload:
//   403 -> back to the user dashboard
//   401 -> api.js refreshes the token; if that fails it fires the logout
//          event and <RequireAdmin> sends the visitor to login.
// ============================================================

import { lazy, Suspense, useEffect, useRef, useState } from "react";

import Loader from "../components/common/Loader";
import { ErrorState } from "../components/ui/States";
import { errorMessageFrom } from "../utils/apiErrors";
import { getAdminMe } from "./adminApi";
import AdminShell from "./AdminShell";
import { ADMIN_NAV } from "./nav";
import "./admin.css";

const PAGES = {
  dashboard: lazy(() => import("./pages/AdminDashboard")),
  users: lazy(() => import("./pages/AdminUsers")),
  properties: lazy(() => import("./pages/AdminProperties")),
  verifications: lazy(() => import("./pages/AdminVerifications")),
  payments: lazy(() => import("./pages/AdminPayments")),
  enquiries: lazy(() => import("./pages/AdminEnquiries")),
  "listing-enquiries": lazy(() => import("./pages/AdminListingEnquiries")),
  chat: lazy(() => import("./pages/AdminSupportChat")),
  professionals: lazy(() => import("./pages/AdminProfessionals")),
  "listing-reports": lazy(() => import("./pages/AdminListingReports")),
  callbacks: lazy(() => import("./pages/AdminCallbacks")),
  reports: lazy(() => import("./pages/AdminReports")),
  settings: lazy(() => import("./pages/AdminSettings")),
};

export default function AdminApp({ page, navigateTo }) {
  const section = page.split("/")[1] || "dashboard";
  const [access, setAccess] = useState({ status: "checking", me: null, error: null });
  const [retry, setRetry] = useState(0);
  // App.jsx recreates navigateTo on every render; keep the latest without
  // re-running the access check for it.
  const navRef = useRef(navigateTo);
  navRef.current = navigateTo;

  useEffect(() => {
    let cancelled = false;
    getAdminMe()
      .then((me) => {
        if (!cancelled) setAccess({ status: "ok", me, error: null });
      })
      .catch((error) => {
        if (cancelled) return;
        if (error?.status === 403) {
          setAccess({ status: "denied", me: null, error });
          navRef.current("dashboard");
        } else if (error?.status === 401) {
          setAccess({ status: "denied", me: null, error });
        } else {
          setAccess((prev) => (prev.status === "ok" ? prev : { status: "error", me: null, error }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [page, retry]);

  if (access.status === "checking") return <Loader label="Verifying administrator access..." />;
  if (access.status === "denied") return <Loader label="Redirecting..." />;
  if (access.status === "error") {
    return (
      <ErrorState
        message={errorMessageFrom(access.error, "Unable to verify administrator access.")}
        onRetry={() => setRetry((n) => n + 1)}
      />
    );
  }

  const Page = PAGES[section] || PAGES.dashboard;
  const title = ADMIN_NAV.find((n) => n.key === `admin/${section}`)?.label || "Admin";

  return (
    <AdminShell active={`admin/${section}`} navigateTo={navigateTo} title={title} me={access.me}>
      <Suspense fallback={<Loader label="Loading..." />}>
        <Page navigateTo={navigateTo} me={access.me} />
      </Suspense>
    </AdminShell>
  );
}
