import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Load data for an admin view. `fetcher` is called whenever `key` (a
 * string built from the filters/page) changes, or on reload(). Responses
 * for an older key are discarded.
 */
export default function useAdminQuery(fetcher, key) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, status: "loading", error: null }));
    fetcherRef
      .current()
      .then((data) => {
        if (!cancelled) setState({ status: "ready", data, error: null });
      })
      .catch((error) => {
        if (!cancelled) setState({ status: "error", data: null, error });
      });
    return () => {
      cancelled = true;
    };
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}
