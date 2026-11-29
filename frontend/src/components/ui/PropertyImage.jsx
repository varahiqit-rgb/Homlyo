import { mediaUrl } from "../../utils/format";

/**
 * Listing photo with responsive AVIF/WebP sources (`image_sources` from the
 * API) and the original upload as the fallback. Intrinsic width/height let
 * the browser reserve space before the image loads (no layout shift).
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
  if (!src) return null;
  const s = p.image_sources;
  return (
    <picture>
      {s?.avif && <source type="image/avif" srcSet={s.avif} sizes={sizes} />}
      {s?.webp && <source type="image/webp" srcSet={s.webp} sizes={sizes} />}
      <img
        className={className}
        src={src}
        alt={p.title || "Property photo"}
        width={s?.width || undefined}
        height={s?.height || undefined}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
      />
    </picture>
  );
}
