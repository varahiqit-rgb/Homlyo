import { useEffect, useRef } from "react";

/**
 * Adds `.is-visible` to `.hm-reveal` elements once they scroll into view.
 * Respects prefers-reduced-motion (reveals immediately, no observer).
 *
 * Usage:
 *   const ref = useScrollReveal();
 *   <section ref={ref}> ...contains .hm-reveal children... </section>
 */
export function useScrollReveal(options = {}) {
  const ref = useRef(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const targets = root.classList.contains("hm-reveal")
      ? [root]
      : Array.from(root.querySelectorAll(".hm-reveal"));

    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      targets.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15, rootMargin: "0px 0px -10% 0px", ...options }
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [options]);

  return ref;
}

