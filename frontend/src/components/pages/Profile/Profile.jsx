import { useCallback, useEffect, useState } from "react";
import {
  UserRound,
  Mail,
  ShieldCheck,
  Lock,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";

import "./Profile.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import PhoneSection from "./PhoneSection";
import PreferencesCard from "./PreferencesCard";
import Badge from "../../ui/Badge";
import { Skeleton, ErrorState } from "../../ui/States";

import { useAuth } from "../../../auth/AuthContext";
import { apiGet, apiPatch, apiPost } from "../../../api/api";
import { confirmEmailChange, requestEmailChange } from "../../../api/authApi";
import { errorMessageFrom } from "../../../utils/apiErrors";

const PROFILE_ENDPOINT = "/api/dashboard/profile/";
const CHANGE_PASSWORD_ENDPOINT = "/api/dashboard/change-password/";

/**
 * Profile — GET/PATCH /api/dashboard/profile/ (name + time zone), the SMS-
 * verified mobile number flow (/api/accounts/phone/ + /confirm/),
 * POST change-password, and the two-step e-mail change
 * (/api/accounts/email-change/ + /confirm/, code sent to the NEW address).
 * `email`, `role` and `is_verified` are read-only on the profile endpoint.
 */
function Profile({ navigateTo }) {
  const { refreshUser } = useAuth();

  const [profile, setProfile] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [error, setError] = useState("");

  const [form, setForm] = useState({ name: "" });
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [saveErr, setSaveErr] = useState("");

  const [pw, setPw] = useState({ old_password: "", new_password: "", confirm_password: "" });
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState("");

  // e-mail change: idle -> code (after request) -> idle
  const [emailStep, setEmailStep] = useState("idle"); // idle | form | code
  const [emailForm, setEmailForm] = useState({ new_email: "", password: "", otp: "" });
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState("");
  const [emailErr, setEmailErr] = useState("");

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      const data = await apiGet(PROFILE_ENDPOINT);
      const u = data.user || data;
      setProfile(u);
      setForm({ name: u.name || "" });
      setStatus("ready");
    } catch (err) {
      setError(
        err?.status === 401
          ? "Your session has expired. Please sign in again."
          : "Unable to load your profile."
      );
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveProfile = async () => {
    setSaveErr("");
    setSavedMsg("");
    if (!form.name.trim()) return setSaveErr("Please enter your name.");

    setSaving(true);
    try {
      const data = await apiPatch(PROFILE_ENDPOINT, { name: form.name.trim() });
      const u = data.user || data;
      setProfile(u);
      setEditing(false);
      setSavedMsg("Profile updated. A confirmation email was sent.");
      refreshUser(); // keep the topbar / context in sync
    } catch (err) {
      setSaveErr(errorMessageFrom(err, "Unable to update your profile."));
    } finally {
      setSaving(false);
    }
  };

  const startEmailChange = async () => {
    setEmailErr("");
    setEmailMsg("");
    if (!emailForm.new_email.trim() || !emailForm.password)
      return setEmailErr("Enter the new email address and your current password.");
    setEmailBusy(true);
    try {
      const data = await requestEmailChange(emailForm.new_email.trim(), emailForm.password);
      setEmailForm((f) => ({ ...f, password: "" }));
      setEmailMsg(data?.detail || "A confirmation code has been sent to the new address.");
      setEmailStep("code");
    } catch (err) {
      setEmailErr(errorMessageFrom(err, "Unable to start the email change."));
    } finally {
      setEmailBusy(false);
    }
  };

  const finishEmailChange = async () => {
    setEmailErr("");
    if (!/^\d{4,8}$/.test(emailForm.otp.trim()))
      return setEmailErr("Enter the code from the email.");
    setEmailBusy(true);
    try {
      await confirmEmailChange(emailForm.otp.trim());
      setEmailStep("idle");
      setEmailForm({ new_email: "", password: "", otp: "" });
      setEmailMsg("Your sign-in email has been updated.");
      await load();
      refreshUser();
    } catch (err) {
      setEmailErr(errorMessageFrom(err, "The code is invalid or has expired."));
    } finally {
      setEmailBusy(false);
    }
  };

  const changePassword = async () => {
    setPwErr("");
    setPwMsg("");
    if (!pw.old_password || !pw.new_password || !pw.confirm_password)
      return setPwErr("Please fill all password fields.");
    if (pw.new_password.length < 10)
      return setPwErr("New password must be at least 10 characters.");
    if (pw.new_password !== pw.confirm_password)
      return setPwErr("New password and confirmation do not match.");

    setPwBusy(true);
    try {
      await apiPost(CHANGE_PASSWORD_ENDPOINT, pw);
      setPw({ old_password: "", new_password: "", confirm_password: "" });
      setPwMsg("Password changed. Other sessions have been signed out.");
    } catch (err) {
      setPwErr(errorMessageFrom(err, "Unable to change your password."));
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <AppShell active="profile" navigateTo={navigateTo} title="Profile">
      <PageHeader
        title="My profile"
        subtitle="Manage your account details and password."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      {status === "loading" && (
        <div className="ap-grid ap-grid--2">
          <Skeleton h={260} r={16} />
          <Skeleton h={260} r={16} />
        </div>
      )}

      {status === "error" && (
        <ErrorState message={error} onRetry={load} />
      )}

      {status === "ready" && profile && (
        <div className="pf-grid">
          {/* ---- Identity ---- */}
          <Card>
            <div className="pf-hero">
              <span className="ap-avatar" style={{ width: 56, height: 56, fontSize: "1.25rem" }}>
                {(profile.name || profile.email || "U").charAt(0).toUpperCase()}
              </span>
              <div>
                <strong>{profile.name || "HOMLYO user"}</strong>
                <div className="pf-muted">{profile.email}</div>
                <div style={{ marginTop: 6, display: "flex", gap: 6 }}>
                  <Badge status="neutral">{profile.role || "user"}</Badge>
                  <Badge status={profile.is_verified ? "verified" : "pending"}>
                    {profile.is_verified ? "Verified" : "Unverified"}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="ap-card__head" style={{ marginTop: 20 }}>
              <h2>Personal information</h2>
              {!editing && (
                <button className="ap-card__link" onClick={() => setEditing(true)}>
                  Edit
                </button>
              )}
            </div>

            <div className="ap-form">
              <div className="hm-field">
                <label className="hm-label"><UserRound size={14} /> Full name</label>
                <input
                  className="hm-input"
                  value={form.name}
                  disabled={!editing}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div className="hm-field">
                <label className="hm-label"><Mail size={14} /> Email (sign-in)</label>
                <input className="hm-input" type="email" value={profile.email || ""} disabled />
                {emailStep === "idle" && (
                  <button
                    type="button"
                    className="ap-card__link"
                    style={{ marginTop: 6 }}
                    onClick={() => { setEmailStep("form"); setEmailMsg(""); setEmailErr(""); }}
                  >
                    Change email
                  </button>
                )}
              </div>

              {emailStep === "form" && (
                <div className="hm-field" aria-label="Change email">
                  <input
                    className="hm-input"
                    type="email"
                    placeholder="New email address"
                    autoComplete="email"
                    value={emailForm.new_email}
                    onChange={(e) => setEmailForm((f) => ({ ...f, new_email: e.target.value }))}
                  />
                  <input
                    className="hm-input"
                    type="password"
                    placeholder="Current password"
                    autoComplete="current-password"
                    style={{ marginTop: 8 }}
                    value={emailForm.password}
                    onChange={(e) => setEmailForm((f) => ({ ...f, password: e.target.value }))}
                  />
                  <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
                    <button className="hm-btn hm-btn--ghost" onClick={() => setEmailStep("idle")} disabled={emailBusy}>
                      Cancel
                    </button>
                    <button className="hm-btn" onClick={startEmailChange} disabled={emailBusy}>
                      {emailBusy ? <><span className="hm-spinner" /> Sending…</> : "Send code"}
                    </button>
                  </div>
                </div>
              )}

              {emailStep === "code" && (
                <div className="hm-field" aria-label="Confirm email change">
                  <input
                    className="hm-input"
                    inputMode="numeric"
                    placeholder="Code from the email"
                    autoComplete="one-time-code"
                    value={emailForm.otp}
                    onChange={(e) => setEmailForm((f) => ({ ...f, otp: e.target.value }))}
                  />
                  <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
                    <button className="hm-btn hm-btn--ghost" onClick={() => setEmailStep("idle")} disabled={emailBusy}>
                      Cancel
                    </button>
                    <button className="hm-btn" onClick={finishEmailChange} disabled={emailBusy}>
                      {emailBusy ? <><span className="hm-spinner" /> Confirming…</> : "Confirm new email"}
                    </button>
                  </div>
                </div>
              )}
              {emailErr && <div className="hm-alert hm-alert--error">{emailErr}</div>}
              {emailMsg && (
                <div className="hm-alert hm-alert--success">
                  <CheckCircle2 size={16} /> {emailMsg}
                </div>
              )}
              <PhoneSection
                key={`${profile.mobile_number}-${profile.phone_verified}`}
                profile={profile}
                onVerified={() => {
                  load();
                  refreshUser();
                }}
              />
              <div className="hm-field">
                <label className="hm-label"><ShieldCheck size={14} /> Account role</label>
                <input className="hm-input" value={profile.role || "user"} disabled />
              </div>

              {saveErr && <div className="hm-alert hm-alert--error">{saveErr}</div>}
              {savedMsg && (
                <div className="hm-alert hm-alert--success">
                  <CheckCircle2 size={16} /> {savedMsg}
                </div>
              )}

              {editing && (
                <div style={{ display: "flex", gap: 10 }}>
                  <button className="hm-btn hm-btn--ghost" onClick={() => { setEditing(false); load(); }} disabled={saving}>
                    Cancel
                  </button>
                  <button className="hm-btn" onClick={saveProfile} disabled={saving}>
                    {saving ? <><span className="hm-spinner" /> Saving…</> : "Save changes"}
                  </button>
                </div>
              )}
            </div>
          </Card>

          <PreferencesCard profile={profile} onSaved={refreshUser} />

          {/* ---- Security ---- */}
          <Card title="Password & security">
            <p className="pf-muted" style={{ marginTop: 0 }}>
              Choose a strong password (10+ characters). Changing it signs out
              every other device.
            </p>
            <div className="ap-form">
              <div className="hm-field">
                <label className="hm-label"><Lock size={14} /> Current password</label>
                <input
                  className="hm-input"
                  type="password"
                  autoComplete="current-password"
                  value={pw.old_password}
                  onChange={(e) => setPw((p) => ({ ...p, old_password: e.target.value }))}
                />
              </div>
              <div className="hm-field">
                <label className="hm-label"><Lock size={14} /> New password</label>
                <input
                  className="hm-input"
                  type="password"
                  autoComplete="new-password"
                  value={pw.new_password}
                  onChange={(e) => setPw((p) => ({ ...p, new_password: e.target.value }))}
                />
              </div>
              <div className="hm-field">
                <label className="hm-label"><Lock size={14} /> Confirm new password</label>
                <input
                  className="hm-input"
                  type="password"
                  autoComplete="new-password"
                  value={pw.confirm_password}
                  onChange={(e) => setPw((p) => ({ ...p, confirm_password: e.target.value }))}
                />
              </div>

              {pwErr && <div className="hm-alert hm-alert--error">{pwErr}</div>}
              {pwMsg && (
                <div className="hm-alert hm-alert--success">
                  <CheckCircle2 size={16} /> {pwMsg}
                </div>
              )}

              <button className="hm-btn" onClick={changePassword} disabled={pwBusy}>
                {pwBusy ? <><span className="hm-spinner" /> Updating…</> : "Update password"}
              </button>
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}

export default Profile;
