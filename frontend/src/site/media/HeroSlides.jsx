import { useEffect, useRef, useState } from "react";

import { reducedMotion } from "../effects";
import { STOCK_PHOTOS } from "./photos";

// Homepage hero backdrop: licensed stock photos only (CC0, licence record in photos.js), never
// listing photos. Purely decorative: no captions, links or slide dots on top.
const SLIDES = [
  { file: "/media/stock/luxury/luxury-architecture.webp" },
  { file: "/media/stock/apartments/apartments-lakeside-towers.webp" },
  { file: "/media/stock/interiors/interiors-home-staircase.webp" },
  { file: "/media/stock/exteriors/exteriors-mumbai-skyline.webp" },
];
const INTERVAL = 6500;

const slidePhotos = () =>
  SLIDES.map((s) => ({ ...s, photo: STOCK_PHOTOS.find((p) => p.file === s.file) })).filter((s) => s.photo);

/**
 * Crossfading, slowly zooming photos behind the hero. They change on their
 * own; they hold still only while keyboard focus is inside the hero (so
 * typing a search isn't distracted), while the tab is hidden, and for
 * visitors who ask for reduced motion.
 */
export default function HeroSlides({ hostRef }) {
  const [slides] = useState(slidePhotos);
  const [idx, setIdx] = useState(0);
  const [paused] = useState(() => reducedMotion());
  const [held, setHeld] = useState(false);
  const timer = useRef(0);

  useEffect(() => {
    const host = hostRef?.current;
    if (!host) return undefined;
    // Only text fields hold the slides (clicking a tab or chip does not).
    const hold = (e) => {
      if (e.target.matches?.("input, select, textarea")) setHeld(true);
    };
    const release = (e) => {
      if (e.relatedTarget?.matches?.("input, select, textarea") && host.contains(e.relatedTarget)) return;
      setHeld(false);
    };
    const vis = () => setHeld(document.hidden);
    host.addEventListener("focusin", hold);
    host.addEventListener("focusout", release);
    document.addEventListener("visibilitychange", vis);
    return () => {
      host.removeEventListener("focusin", hold);
      host.removeEventListener("focusout", release);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [hostRef]);

  useEffect(() => {
    if (paused || held || slides.length < 2) return undefined;
    timer.current = window.setTimeout(() => setIdx((i) => (i + 1) % slides.length), INTERVAL);
    return () => window.clearTimeout(timer.current);
  }, [idx, paused, held, slides.length]);

  if (!slides.length) return null;

  return (
    <div className="hp-slides" aria-hidden="true">
      {slides.map((s, i) => (
        <figure key={s.file} className={`hp-slide${i === idx ? " is-on" : ""}${paused ? " is-still" : ""}`}>
          <img
            src={s.photo.file}
            srcSet={s.photo.width > 800 ? `${s.photo.file.replace(/\.webp$/, "-800.webp")} 800w, ${s.photo.file} ${s.photo.width}w` : undefined}
            sizes="100vw"
            alt=""
            loading={i === 0 ? "eager" : "lazy"}
            fetchPriority={i === 0 ? "high" : undefined}
            decoding="async"
          />
        </figure>
      ))}
    </div>
  );
}
