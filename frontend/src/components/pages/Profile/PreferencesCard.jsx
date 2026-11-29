import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, Coins } from "lucide-react";

import Card from "../../ui/Card";
import { apiPatch } from "../../../api/api";
import { loadExchangeRates } from "../../../hooks/useDisplayCurrency";
import { errorMessageFrom } from "../../../utils/apiErrors";
import {
  browserTimeZone,
  getDisplayCurrency,
  listTimeZones,
  setDisplayCurrency,
  setSavedTimeZone,
} from "../../../utils/preferences";

/**
 * Regional display preferences.
 * - Time zone: saved on the account (PATCH /api/dashboard/profile/) so every
 *   device shows dates the same way. Blank = this browser's zone.
 * - Display currency: per device. Prices stay in INR; a converted amount is
 *   only shown as an indicative extra when the server has exchange rates.
 */
export default function PreferencesCard({ profile, onSaved }) {
  const zones = useMemo(() => listTimeZones(), []);
  const detected = browserTimeZone();

  const [tz, setTz] = useState(profile.timezone || "");
  const [currency, setCurrency] = useState(getDisplayCurrency);
  const [rates, setRates] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    loadExchangeRates().then((r) => alive && setRates(r));
    return () => {
      alive = false;
    };
  }, []);

  const currencies = rates?.enabled ? Object.keys(rates.rates || {}) : [];

  const saveTimeZone = async () => {
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      await apiPatch("/api/dashboard/profile/", { timezone: tz });
      setSavedTimeZone(tz);
      setMsg("Time zone saved.");
      onSaved?.();
    } catch (e) {
      setErr(errorMessageFrom(e, "Unable to save your time zone."));
    } finally {
      setBusy(false);
    }
  };

  const changeCurrency = (code) => {
    setCurrency(code);
    setDisplayCurrency(code);
  };

  return (
    <Card title="Region & display">
      <div className="ap-form">
        <div className="hm-field">
          <label className="hm-label" htmlFor="pf-tz">
            <Clock size={14} /> Time zone for dates and times
          </label>
          <select id="pf-tz" className="hm-input" value={tz} onChange={(e) => setTz(e.target.value)}>
            <option value="">Automatic - this device ({detected})</option>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <span className="pf-muted">
            Inspection and visit slots are always shown in India time (IST) with your local time alongside.
          </span>
          <button className="hm-btn" style={{ marginTop: 8 }} onClick={saveTimeZone} disabled={busy}>
            {busy ? <><span className="hm-spinner" /> Saving…</> : "Save time zone"}
          </button>
        </div>

        <div className="hm-field">
          <label className="hm-label" htmlFor="pf-currency">
            <Coins size={14} /> Show prices also in
          </label>
          <select
            id="pf-currency"
            className="hm-input"
            value={currencies.includes(currency) ? currency : "INR"}
            onChange={(e) => changeCurrency(e.target.value)}
            disabled={!currencies.length}
          >
            <option value="INR">INR only</option>
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <span className="pf-muted">
            {currencies.length
              ? "Property prices are set and paid in Indian Rupees (INR). Converted amounts are indicative only."
              : "Currency conversion is not enabled on this server. Prices are shown in Indian Rupees (INR)."}
          </span>
        </div>

        {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}
        {msg && (
          <div className="hm-alert hm-alert--success" role="status">
            <CheckCircle2 size={16} /> {msg}
          </div>
        )}
      </div>
    </Card>
  );
}
