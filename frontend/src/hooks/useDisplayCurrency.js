// ============================================================
// Display-currency hook: the visitor's chosen currency + the backend's
// indicative INR rates. The rates request is made at most once per page
// load and shared by every price on screen.
// ============================================================

import { useEffect, useState } from "react";

import { apiGet } from "../api/api";
import { getDisplayCurrency, PREFERENCES_EVENT } from "../utils/preferences";

const RATES_URL = "/api/properties/properties/exchange-rates/";
const DISABLED = { base: "INR", enabled: false, rates: {} };

let ratesPromise = null;

export const loadExchangeRates = () => {
  if (!ratesPromise) {
    ratesPromise = apiGet(RATES_URL, { authenticated: false })
      .then((d) => (d && typeof d === "object" ? d : DISABLED))
      .catch(() => DISABLED);
  }
  return ratesPromise;
};

export default function useDisplayCurrency() {
  const [currency, setCurrency] = useState(getDisplayCurrency);
  const [rates, setRates] = useState(DISABLED);

  useEffect(() => {
    const sync = () => setCurrency(getDisplayCurrency());
    window.addEventListener(PREFERENCES_EVENT, sync);
    return () => window.removeEventListener(PREFERENCES_EVENT, sync);
  }, []);

  useEffect(() => {
    // Nothing to fetch for the (default) INR-only display.
    if (currency === "INR") return undefined;
    let alive = true;
    loadExchangeRates().then((r) => alive && setRates(r));
    return () => {
      alive = false;
    };
  }, [currency]);

  const rate = rates.enabled ? rates.rates?.[currency] : undefined;
  return { currency, rate, rates };
}
