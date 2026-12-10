import { useMemo } from "react";

import { photosFor } from "./photos";
import { scene } from "./scene";

// Which illustration to draw for a photo category when no licensed
// photo has been added yet.
const SCENE_FOR = {
  apartments: "towers", villas: "villa", houses: "gated", luxury: "villa",
  "plots-lands": "plot", commercial: "office", "gated-communities": "gated",
  "new-projects": "project", interiors: "interior", exteriors: "towers",
};

/**
 * A marketing image slot. Shows a licensed stock photo for `category` when
 * one is recorded in photos.js, otherwise an original illustration. No
 * credit is shown on the site (every photo shown is CC0); the licence record
 * stays in photos.js. Never used for listing photos.
 */
export default function Visual({
  category, mood = "golden", seed = 1, alt = "", className = "", eager = false,
  sizes = "(max-width: 760px) 100vw, 50vw",
}) {
  const photo = useMemo(() => {
    const list = photosFor(category);
    return list.length ? list[(seed - 1) % list.length] : null;
  }, [category, seed]);
  const svg = useMemo(
    () => (photo ? "" : scene(SCENE_FOR[category] || "towers", mood, seed)),
    [photo, category, mood, seed]
  );

  // Concept slots (documents, keys, a city...) have no matching drawing: show
  // nothing rather than a picture that doesn't fit the text beside it.
  if (!photo && !SCENE_FOR[category]) return null;

  if (photo) {
    return (
      <figure className={`st-photo ${className}`.trim()}>
        <img
          src={photo.file}
          srcSet={photo.width > 800 ? `${photo.file.replace(/\.webp$/, "-800.webp")} 800w, ${photo.file} ${photo.width}w` : undefined}
          sizes={sizes}
          alt={photo.alt || alt}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : undefined}
          decoding="async"
        />
      </figure>
    );
  }
  return (
    <figure className={`st-photo ${className}`.trim()}>
      <div
        role="img"
        aria-label={alt ? `Illustration: ${alt}` : "Illustration"}
        style={{ width: "100%", height: "100%" }}
        // Our own generated SVG - no user input reaches this string.
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </figure>
  );
}
