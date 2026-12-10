import { useEffect, useState } from "react";

import Card, { PageHeader } from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import { ErrorState, ListSkeleton } from "../../components/ui/States";
import { useAuth } from "../../auth/AuthContext";
import { errorMessageFrom } from "../../utils/apiErrors";
import { changePassword, getProfile, getSystem, updateProfile } from "../adminApi";
import { Alert, KeyValues } from "../components";
import useAdminQuery from "../useAdminQuery";

const plural = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"}`;

export default function AdminSettings({ me, navigateTo }) {
  return (
    <>
      <PageHeader title="Admin profile and settings" subtitle="Your administrator account and a read-only view of platform configuration." />
      <div className="ap-grid ap-grid--2">
        <ProfileCard me={me} navigateTo={navigateTo} />
        <PasswordCard />
        <SystemCard />
        <SecurityCard me={me} />
      </div>
    </>
  );
}

function ProfileCard({ me, navigateTo }) {
  const { refreshUser } = useAuth();
  const profile = useAdminQuery(getProfile, "profile");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ tone: "", text: "" });

  useEffect(() => {
    if (profile.data) setName(profile.data.name || "");
  }, [profile.data]);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ tone: "", text: "" });
    try {
      await updateProfile({ name: name.trim() });
      await refreshUser();
      setMsg({ tone: "success", text: "Profile saved." });
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Profile">
      {profile.status === "loading" && !profile.data && <ListSkeleton rows={2} />}
      {profile.status === "error" && <ErrorState message={errorMessageFrom(profile.error)} onRetry={profile.reload} />}
      {profile.data && (
        <form className="ap-form" onSubmit={save}>
          <Alert tone={msg.tone || "info"}>{msg.text}</Alert>
          <label className="hm-field">
            <span className="hm-label">Name</span>
            <input className="hm-input" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} />
          </label>
          <KeyValues
            items={[
              ["Sign-in e-mail", profile.data.email],
              ["Access level", me?.is_superuser ? <Badge key="s" status="superuser">Superuser</Badge> : <Badge key="a" status="admin">Administrator</Badge>],
            ]}
          />
          <p className="adm-note">
            E-mail, phone and time zone changes use the verified flows on your{" "}
            <button type="button" className="ap-card__link" onClick={() => navigateTo("profile")}>
              account profile
            </button>.
          </p>
          <div>
            <button className="hm-btn" type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save profile"}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

function PasswordCard() {
  const empty = { old_password: "", new_password: "", confirm_password: "" };
  const [pw, setPw] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ tone: "", text: "" });

  const submit = async (e) => {
    e.preventDefault();
    setMsg({ tone: "", text: "" });
    if (!pw.old_password || !pw.new_password || !pw.confirm_password) {
      return setMsg({ tone: "error", text: "Please fill all password fields." });
    }
    if (pw.new_password.length < 10) {
      return setMsg({ tone: "error", text: "New password must be at least 10 characters." });
    }
    if (pw.new_password !== pw.confirm_password) {
      return setMsg({ tone: "error", text: "New password and confirmation do not match." });
    }
    setBusy(true);
    try {
      await changePassword(pw);
      setPw(empty);
      setMsg({ tone: "success", text: "Password changed. Other sessions have been signed out." });
    } catch (err) {
      setMsg({ tone: "error", text: errorMessageFrom(err, "Unable to change your password.") });
    } finally {
      setBusy(false);
    }
  };

  const field = (key, label, autoComplete) => (
    <label className="hm-field">
      <span className="hm-label">{label}</span>
      <input
        className="hm-input"
        type="password"
        autoComplete={autoComplete}
        value={pw[key]}
        onChange={(e) => setPw((p) => ({ ...p, [key]: e.target.value }))}
      />
    </label>
  );

  return (
    <Card title="Change password">
      <form className="ap-form" onSubmit={submit}>
        <Alert tone={msg.tone || "info"}>{msg.text}</Alert>
        {field("old_password", "Current password", "current-password")}
        {field("new_password", "New password", "new-password")}
        {field("confirm_password", "Confirm new password", "new-password")}
        <div>
          <button className="hm-btn" type="submit" disabled={busy}>
            {busy ? "Changing…" : "Change password"}
          </button>
        </div>
      </form>
    </Card>
  );
}

function SystemCard() {
  const sys = useAdminQuery(getSystem, "system");
  const s = sys.data;
  return (
    <Card title="Platform configuration (read-only)">
      {sys.status === "loading" && !s && <ListSkeleton rows={3} />}
      {sys.status === "error" && <ErrorState message={errorMessageFrom(sys.error)} onRetry={sys.reload} />}
      {s && (
        <>
          <KeyValues
            items={[
              ["Environment", s.environment],
              ["Debug mode", s.debug ? <Badge key="d" status="pending">On</Badge> : "Off"],
              ["Payment gateway", `${s.payments.provider} · ${s.payments.mode} mode · ${s.payments.currency}`],
              ["E-mail delivery", s.email_backend],
              ["SMS provider", s.sms_provider || "—"],
              ["Access token lifetime", plural(s.jwt.access_minutes, "minute")],
              ["Refresh token lifetime", plural(s.jwt.refresh_days, "day")],
            ]}
          />
          <p className="adm-note">
            Payment, e-mail and SMS settings are managed in the server environment and cannot be changed from
            this dashboard.
          </p>
          {s.scheduler && <SchedulerStatus scheduler={s.scheduler} />}
        </>
      )}
    </Card>
  );
}

const JOB_LABELS = {
  send_queued_emails: "E-mail queue",
  send_membership_reminders: "Membership reminders",
  expire_subscriptions: "Expire memberships",
  send_saved_search_alerts: "Saved-search alerts & digests",
};

function SchedulerStatus({ scheduler }) {
  return (
    <div className="adm-sched">
      <h3 className="adm-h3">
        Background jobs{" "}
        <Badge status={scheduler.healthy ? "active" : "warning"}>{scheduler.healthy ? "Running" : "Needs attention"}</Badge>
      </h3>
      <table className="adm-sched__table">
        <thead><tr><th scope="col">Job</th><th scope="col">Last finished</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {scheduler.jobs.map((j) => (
            <tr key={j.job}>
              <td>{JOB_LABELS[j.job] || j.job}</td>
              <td>{j.last_finished ? new Date(j.last_finished).toLocaleString("en-IN") : "Never"}</td>
              <td>
                {!j.runs ? "Not run yet" : j.late ? "Late" : j.last_ok ? "OK" : "Failed"}
                {j.last_error && <small className="adm-sched__err" title={j.last_error}> · {j.last_error.slice(0, 60)}</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!scheduler.healthy && (
        <p className="adm-note">
          Alerts, digests and reminders are sent by <code>python manage.py run_scheduler</code>. Check that the process is
          running on the server and that e-mail delivery works.
        </p>
      )}
    </div>
  );
}

function SecurityCard({ me }) {
  return (
    <Card title="How admin access works">
      <ul className="adm-note" style={{ margin: 0, paddingLeft: "1.1rem", display: "grid", gap: 6, fontSize: "var(--hm-fs-sm)" }}>
        <li>Every admin page and API request is checked by the server against your live account.</li>
        <li>Access requires an active, verified account with the admin role or superuser status.</li>
        <li>Role changes, deactivations, verification decisions, refunds and denied access attempts are written to the security audit log.</li>
        <li>
          {me?.is_superuser
            ? "As a superuser you can grant or remove the admin role."
            : "Only a superuser can grant or remove the admin role or change another administrator."}
        </li>
        <li>Nobody can change their own role or deactivate their own account, and the last administrator cannot be removed.</li>
      </ul>
    </Card>
  );
}
