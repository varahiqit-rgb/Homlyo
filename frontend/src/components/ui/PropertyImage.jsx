import { useState } from "react";
import { ImageOff } from "lucide-react";

import { mediaUrl } from "../../utils/format";
import "./PropertyImage.css";

/**
 * Listing photo with responsive AVIF/WebP sources (`image_sources` from the
 * API) and the original upload as the fallback. Intrinsic width/height let
 * the browser reserve space before the image loads (no layout shift).
 *
 * A <picture> never falls back by itself: if the browser picks the AVIF or
 * WebP variant and that file fails (missing on the server, wrong MIME type),
 * it shows a broken image. So a failed load steps down:
 *   variants -> the original upload only -> a neutral "photo unavailable"
 * placeholder, never a broken-image icon.
 *
 * `sizes` describes the rendered width: cards are ~1/3 of the container
 * on desktop and full width on phones.
 */
export default function PropertyImage({
  property: p,
  sizes = "(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 380px",
  priority = false,
  className = "",
}) {
  const src = mediaUrl(p?.image);
  // 0 = variants + original, 1 = original only, 2 = placeholder.
  // Keyed on the URL so a different photo starts over at 0.
  const [failed, setFailed] = useState({ src, level: 0 });
  const level = failed.src === src ? failed.level : 0;
  const [loaded, setLoaded] = useState(false);

  if (!src) return null;
  if (level >= 2) {
    return (
      <span className={`pimg-fallback ${className}`} role="img" aria-label={`${p.title || "Property photo"} (photo unavailable)`}>
        <ImageOff size={26} aria-hidden="true" />
        <span>Photo unavailable</span>
      </span>
    );
  }

  const s = level === 0 ? p.image_sources : null;
  const onError = () => setFailed({ src, level: level + 1 });
  return (
    <picture className={`pimg${loaded ? " is-loaded" : ""}`} key={`${src}:${level}`}>
      {s?.avif && <source type="image/avif" srcSet={s.avif} sizes={sizes} />}
      {s?.webp && <source type="image/webp" srcSet={s.webp} sizes={sizes} />}
      <img
        className={className}
        src={src}
        alt={p.title || "Property photo"}
        width={p.image_sources?.width || undefined}
        height={p.image_sources?.height || undefined}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={onError}
      />
    </picture>
  );
}
