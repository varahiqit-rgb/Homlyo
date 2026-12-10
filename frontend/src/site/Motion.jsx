import { useEffect, useState } from "react";

import { reducedMotion } from "./effects";

/** Shows after the visitor has scrolled well down the page. */
export function BackToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 1400);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!show) return null;
  return (
    <button type="button" className="st-totop" aria-label="Back to top"
      onClick={() => window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" })}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
        <path d="M12 19V5M5 12l7-7 7 7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/**
 * Counts up to a real number once it scrolls into view (no invented
 * figures: it only animates the value it is given).
 */
export function CountUp({ value, format = (n) => n.toLocaleString("en-IN"), duration = 900 }) {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(() => (reducedMotion() || typeof IntersectionObserver === "undefined" ? target : 0));
  const [el, setEl] = useState(null);
  useEffect(() => {
    if (!el || reducedMotion() || typeof IntersectionObserver === "undefined") {
      setShown(target);
      return undefined;
    }
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (t) => {
        const k = Math.min(1, (t - t0) / duration);
        setShown(Math.round(target * (1 - (1 - k) ** 3)));
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [el, target, duration]);
  return (
    <span ref={setEl}>
      <span className="sr-only">{format(target)}</span>
      <span aria-hidden="true">{format(shown)}</span>
    </span>
  );
}
