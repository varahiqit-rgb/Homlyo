import { useEffect, useState } from "react";

import { arePaymentsDisabled, getPaymentConfig } from "../api/paymentApi";

/**
 * Whether the server reports payments as switched off
 * (GET /api/payments/config/ -> enabled: false). False until known, so a
 * failed config request never hides the plans - the backend still answers
 * every payment call with 503 while payments are off.
 */
export default function usePaymentsDisabled() {
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    let alive = true;
    getPaymentConfig()
      .then((config) => {
        if (alive) setDisabled(arePaymentsDisabled(config));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  return disabled;
}
