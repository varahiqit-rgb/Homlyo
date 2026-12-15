// ============================================================
// HOMLYO public-site motion. One hook, run by SiteLayout:
//   * reveal  - sections and cards fade/slide in as they scroll into view
//   * header  - compacts and gains a shadow once the page is scrolled
//   * tilt    - category tiles lean gently towards the pointer
//   * hero    - homepage hero photos drift with the pointer (parallax)
//   * progress- reading-progress bar on guide articles
//   * top     - "back to top" button after a long scroll
// Everything is skipped for prefers-reduced-motion, and content is never
// hidden unless this script is running (the hiding class is added by JS).
// ============================================================

import { useEffect } from "react";

const REVEAL = [
  ".st-sechead", ".hp-cat", ".hp-area", ".wy-card", ".st-card-link", ".hp-guide", ".pg-guide",
  ".ar-stat", ".ar-state", ".in-tile", ".pc", ".pp-section", ".hvs-panel", ".hvs-card", ".wy-promise", ".wy-cta",
  ".hp-svc", ".st-grid > .st-card", ".pg-steps li", ".pp-similar li", ".pg-stack > *", ".psf-explain",
].join(",");

// Signed-in dashboard + admin panel: cards, stats, rows and sections.
export const APP_REVEAL = [
  ".ap-card", ".ap-stat", ".ap-prop", ".ap-listrow", ".adm-section", ".ap-state", ".vf-audience",
  ".ap-propgrid > *", ".ap-list > li",
].join(",");

export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Fade / slide elements matching `selector` in as they scroll into view.
 * Elements already on screen show at once. Returns a cleanup that never
 * leaves content hidden.
 */
function startReveal(root, selector) {
  // -- reveal on scroll --------------------------------------------------
  // State lives in data-reveal ("wait" -> "in"), not in className: React
  // rewrites className on re-render and would hide a shown element again.
  // Tracking is per effect run (WeakSet), so a re-run (StrictMode, remount)
  // re-observes everything still waiting instead of skipping it.
  const show = (el) => { el.dataset.reveal = "in"; };
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => {
      if (e.isIntersecting) {
        show(e.target);
        io.unobserve(e.target);
      }
    }),
    { rootMargin: "0px 0px -4% 0px", threshold: 0 },
  );
  const watched = new WeakSet();
  const scan = () => {
    root.querySelectorAll(selector).forEach((el) => {
      if (el.dataset.reveal === "in" || watched.has(el)) return;
      watched.add(el);
      const r = el.getBoundingClientRect();
      // On screen (or already scrolled past): show now, no animation wait.
      if (r.top < window.innerHeight) {
        show(el);
        return;
      }
      const sibs = el.parentElement ? [...el.parentElement.children] : [];
      el.style.setProperty("--reveal-delay", `${Math.min(sibs.indexOf(el), 6) * 70}ms`);
      el.dataset.reveal = "wait";
      io.observe(el);
    });
  };
  scan();
  let pending = 0;
  const mo = new MutationObserver(() => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(scan);
  });
  mo.observe(root, { childList: true, subtree: true });

  return () => {
    root.querySelectorAll('[data-reveal="wait"]').forEach(show);
    io.disconnect();
    mo.disconnect();
    cancelAnimationFrame(pending);
  };
}

/**
 * Scroll reveal for any page frame (the signed-in dashboard and the admin
 * panel use it with their own card selectors). Off for reduced motion.
 */
export function useReveal(rootRef, selector) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || reducedMotion() || typeof IntersectionObserver === "undefined") return undefined;
    document.documentElement.classList.add("js-motion");
    return startReveal(root, selector);
  }, [rootRef, selector]);
}

export function useSiteEffects(rootRef) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || reducedMotion() || typeof IntersectionObserver === "undefined") return undefined;
    const doc = document.documentElement;
    doc.classList.add("js-motion");

    const stopReveal = startReveal(root, REVEAL);

    // -- header + reading progress ----------------------------------------
    const header = root.querySelector(".st-header");
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        header?.classList.toggle("is-scrolled", window.scrollY > 12);
        const article = root.querySelector(".pg-article__body");
        if (article) {
          const r = article.getBoundingClientRect();
          const total = Math.max(1, r.height - window.innerHeight * 0.6);
          const p = Math.min(1, Math.max(0, -r.top / total));
          doc.style.setProperty("--read-progress", p.toFixed(3));
        }
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // -- tilt + hero parallax (pointer devices only) -----------------------
    const fine = window.matchMedia?.("(pointer: fine)").matches;
    const onMove = (e) => {
      const tile = e.target.closest?.(".hp-cat");
      if (tile) {
        const r = tile.getBoundingClientRect();
        tile.style.setProperty("--tx", ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
        tile.style.setProperty("--ty", ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
      }
      const hero = e.target.closest?.(".hp-hero");
      if (hero) {
        const r = hero.getBoundingClientRect();
        hero.style.setProperty("--mx", ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
        hero.style.setProperty("--my", ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
      }
    };
    const onLeave = (e) => {
      const tile = e.target.closest?.(".hp-cat");
      if (tile && !tile.contains(e.relatedTarget)) {
        tile.style.setProperty("--tx", 0);
        tile.style.setProperty("--ty", 0);
      }
    };
    if (fine) {
      root.addEventListener("pointermove", onMove, { passive: true });
      root.addEventListener("pointerout", onLeave, { passive: true });
    }

    return () => {
      stopReveal();
      window.removeEventListener("scroll", onScroll);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerout", onLeave);
      doc.style.removeProperty("--read-progress");
    };
  }, [rootRef]);
}
