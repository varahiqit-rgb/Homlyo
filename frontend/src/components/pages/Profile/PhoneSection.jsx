import { useState } from "react";
import { CheckCircle2, Phone } from "lucide-react";

import Badge from "../../ui/Badge";
import PhoneInput from "../../ui/PhoneInput/PhoneInput";
import { confirmPhoneVerification, requestPhoneVerification } from "../../../api/authApi";
import { errorMessageFrom } from "../../../utils/apiErrors";

/**
 * Mobile number on the profile. The number can only be (re)verified or
 * changed with an SMS code sent to it - POST /api/accounts/phone/ then
 * /confirm/. Changing to a different number also needs the password.
 * Accounts created before phone verification existed use this to verify
 * the number already on file.
 */
export default function PhoneSection({ profile, onVerified }) {
  const current = profile.mobile_number || profile.mobile || "";
  const verified = Boolean(profile.phone_verified);

  const [step, setStep] = useState("idle"); // idle | form | code
  const [phone, setPhone] = useState({
    country: profile.phone_country || "IN",
    national: current,
    e164: current,
    valid: Boolean(current),
  });
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const changing = phone.e164 && phone.e164 !== current;

  const open = () => {
    setStep("form");
    setMsg("");
    setErr("");
  };

  const send = async () => {
    setErr("");
    setMsg("");
    if (!phone.valid) return setErr("Enter a valid mobile number for the selected country.");
    if (changing && !password) return setErr("Enter your current password to change your number.");
    setBusy(true);
    try {
      const data = await requestPhoneVerification({
        mobile: phone.e164,
        country: phone.country,
        password: changing ? password : "",
      });
      setPassword("");
      setMsg(
        data?.sms_simulated
          ? "Development mode: the SMS was not really sent - the code is printed in the backend console."
          : data?.detail || "A verification code has been sent."
      );
      setStep("code");
    } catch (e) {
      setErr(errorMessageFrom(e, "Unable to send the verification code."));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setErr("");
    if (!/^\d{4,8}$/.test(otp.trim())) return setErr("Enter the code from the SMS.");
    setBusy(true);
    try {
      await confirmPhoneVerification(otp.trim());
      setStep("idle");
      setOtp("");
      setMsg("Your mobile number is verified.");
      onVerified?.();
    } catch (e) {
      setErr(errorMessageFrom(e, "The code is invalid or has expired."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hm-field">
      <label className="hm-label" htmlFor="pf-mobile">
        <Phone size={14} /> Mobile number
      </label>
      <div className="pf-phone">
        <input id="pf-mobile" className="hm-input" value={current || "Not set"} disabled />
        <Badge status={verified ? "verified" : "pending"}>{verified ? "Verified" : "Not verified"}</Badge>
      </div>

      {step === "idle" && (
        <button type="button" className="ap-card__link" style={{ marginTop: 6 }} onClick={open}>
          {verified || !current ? "Change mobile number" : "Verify mobile number"}
        </button>
      )}

      {!verified && current && step === "idle" && !msg && (
        <div className="hm-alert hm-alert--warning" style={{ marginTop: 8 }}>
          Please verify your mobile number with an SMS code. New accounts need a
          verified email and mobile number.
        </div>
      )}

      {step === "form" && (
        <div className="pf-subform" aria-label="Verify or change mobile number">
          <PhoneInput
            id="pf-new-mobile"
            label="Mobile number to verify"
            country={phone.country}
            value={phone.national}
            onChange={setPhone}
          />
          {changing && (
            <input
              className="hm-input"
              type="password"
              placeholder="Current password"
              autoComplete="current-password"
              aria-label="Current password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          <div className="pf-actions">
            <button className="hm-btn hm-btn--ghost" onClick={() => setStep("idle")} disabled={busy}>
              Cancel
            </button>
            <button className="hm-btn" onClick={send} disabled={busy}>
              {busy ? <><span className="hm-spinner" /> Sending…</> : "Send SMS code"}
            </button>
          </div>
        </div>
      )}

      {step === "code" && (
        <div className="pf-subform" aria-label="Confirm mobile number">
          <input
            className="hm-input"
            inputMode="numeric"
            placeholder="Code from the SMS"
            aria-label="Code from the SMS"
            autoComplete="one-time-code"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 8))}
          />
          <div className="pf-actions">
            <button className="hm-btn hm-btn--ghost" onClick={() => setStep("form")} disabled={busy}>
              Back
            </button>
            <button className="hm-btn" onClick={confirm} disabled={busy}>
              {busy ? <><span className="hm-spinner" /> Confirming…</> : "Confirm"}
            </button>
          </div>
        </div>
      )}

      {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}
      {msg && (
        <div className="hm-alert hm-alert--success" role="status">
          <CheckCircle2 size={16} /> {msg}
        </div>
      )}
    </div>
  );
}
