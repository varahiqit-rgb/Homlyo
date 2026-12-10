import { useCallback, useEffect, useState } from "react";
import { Bell, ChevronRight, CreditCard, Crown, LogOut, RefreshCw, UserRound } from "lucide-react";

import "../Profile/Profile.css";
import "../../listings/listings.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import { ErrorState, Skeleton } from "../../ui/States";
import PreferencesCard from "../Profile/PreferencesCard";
import PasswordCard from "./PasswordCard";

import { useAuth } from "../../../auth/AuthContext";
import { apiGet } from "../../../api/api";

const PROFILE_ENDPOINT = "/api/dashboard/profile/";

const LINKS = [
  { page: "profile", label: "Profile details", hint: "Name, sign-in email and mobile number", Icon: UserRound },
  { page: "notifications", label: "Notifications", hint: "Alerts about your listings and services", Icon: Bell },
  { page: "memberships", label: "Memberships", hint: "Plans and free-listing allowance", Icon: Crown },
  { page: "payments", label: "Orders & payments", hint: "Receipts for protection plans and memberships", Icon: CreditCard },
];

/**
 * SETTINGS - password, regional display preferences and account links.
 * Uses the existing endpoints only (profile, change-password); no new
 * account capability is added here.
 */
function Settings({ navigateTo }) {
  const { refreshUser, logout } = useAuth();
  const [profile, setProfile] = useState(null);
  const [status, setStatus] = useState("loading");

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const data = await apiGet(PROFILE_ENDPOINT);
      setProfile(data.user || data);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const signOut = async () => {
    await logout();
    navigateTo("home");
  };

  return (
    <AppShell active="settings" navigateTo={navigateTo} title="Settings">
      <PageHeader
        title="Settings"
        subtitle="Security, display preferences and account shortcuts."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      <div className="pf-grid">
        <PasswordCard />

        {status === "loading" && <Skeleton h={260} r={16} />}
        {status === "error" && <ErrorState message="Unable to load your preferences." onRetry={load} />}
        {status === "ready" && profile && <PreferencesCard profile={profile} onSaved={refreshUser} />}

        <Card title="Account">
          <ul className="st-links">
            {LINKS.map(({ page, label, hint, Icon }) => (
              <li key={page}>
                <button type="button" className="st-link" onClick={() => navigateTo(page)}>
                  <Icon size={18} aria-hidden="true" />
                  <span>
                    <strong>{label}</strong>
                    <small>{hint}</small>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="hm-btn hm-btn--ghost" onClick={signOut} style={{ marginTop: 12 }}>
            <LogOut size={15} aria-hidden="true" /> Sign out
          </button>
        </Card>
      </div>
    </AppShell>
  );
}

export default Settings;
