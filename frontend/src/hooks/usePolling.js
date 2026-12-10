import { useEffect, useRef } from "react";

const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

/**
 * Run `fn` every `intervalMs` while `enabled` and the tab is visible.
 * Runs once immediately, again as soon as the tab becomes visible, and
 * never overlaps calls (the next tick waits for the previous promise).
 */
export default function usePolling(fn, intervalMs, enabled = true, deps = []) {
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    let stopped = false;
    let running = false;

    const tick = async () => {
      if (stopped || running) return;
      if (isHidden()) {
        schedule();
        return;
      }
      running = true;
      try {
        await fnRef.current();
      } catch {
        /* the caller handles its own errors */
      } finally {
        running = false;
        schedule();
      }
    };
    const schedule = () => {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(tick, intervalMs);
    };
    const onVisible = () => {
      if (!isHidden()) {
        clearTimeout(timer);
        tick();
      }
    };

    tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, intervalMs, ...deps]);
}
