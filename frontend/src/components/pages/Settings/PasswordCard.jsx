import { useState } from "react";
import { CheckCircle2, Eye, EyeOff, Lock } from "lucide-react";

import Card from "../../ui/Card";
import { apiPost } from "../../../api/api";
import { errorMessageFrom, fieldErrorsFrom } from "../../../utils/apiErrors";

const CHANGE_PASSWORD_ENDPOINT = "/api/dashboard/change-password/";
const EMPTY = { old_password: "", new_password: "", confirm_password: "" };

/** POST /api/dashboard/change-password/ - same server-side password policy
 * as registration; signs out every other session on success. */
export default function PasswordCard() {
  const [pw, setPw] = useState(EMPTY);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [fieldErr, setFieldErr] = useState({});

  const change = async (e) => {
    e.preventDefault();
    setErr("");
    setMsg("");
    const local = {};
    if (!pw.old_password) local.old_password = "Enter your current password.";
    if (pw.new_password.length < 10) local.new_password = "Use at least 10 characters.";
    if (pw.new_password && pw.new_password !== pw.confirm_password) {
      local.confirm_password = "The new passwords do not match.";
    }
    setFieldErr(local);
    if (Object.keys(local).length) return;

    setBusy(true);
    try {
      await apiPost(CHANGE_PASSWORD_ENDPOINT, pw);
      setPw(EMPTY);
      setMsg("Password changed. Other sessions have been signed out.");
    } catch (error) {
      const fields = fieldErrorsFrom(error) || {};
      setFieldErr(fields);
      setErr(errorMessageFrom(error, "Unable to change your password."));
    } finally {
      setBusy(false);
    }
  };

  const field = (key, label, autoComplete) => (
    <div className="hm-field">
      <label className="hm-label" htmlFor={`pw-${key}`}>
        <Lock size={14} aria-hidden="true" /> {label}
      </label>
      <input
        id={`pw-${key}`}
        className="hm-input"
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        value={pw[key]}
        onChange={(e) => setPw((p) => ({ ...p, [key]: e.target.value }))}
        aria-invalid={Boolean(fieldErr[key])}
        aria-describedby={fieldErr[key] ? `pw-${key}-err` : undefined}
      />
      {fieldErr[key] && (
        <span id={`pw-${key}-err`} className="ff__error" role="alert">
          {Array.isArray(fieldErr[key]) ? fieldErr[key].join(" ") : fieldErr[key]}
        </span>
      )}
    </div>
  );

  return (
    <Card title="Password & security">
      <p className="pf-muted" style={{ marginTop: 0 }}>
        Choose a strong password (10+ characters). Changing it signs out every other device.
      </p>
      <form className="ap-form" onSubmit={change} noValidate>
        {field("old_password", "Current password", "current-password")}
        {field("new_password", "New password", "new-password")}
        {field("confirm_password", "Confirm new password", "new-password")}
        <label className="ff__check">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          {show ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} Show passwords
        </label>

        {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}
        {msg && (
          <div className="hm-alert hm-alert--success" role="status">
            <CheckCircle2 size={16} /> {msg}
          </div>
        )}

        <button className="hm-btn" type="submit" disabled={busy}>
          {busy ? <><span className="hm-spinner" /> Updating…</> : "Update password"}
        </button>
      </form>
    </Card>
  );
}
