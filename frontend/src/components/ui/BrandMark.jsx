import { useId } from "react";

/**
 * HOMLYO logo mark (original drawing, approved Phase 1 concept).
 * The "H" tile becomes a house: two posts, the crossbar is the floor and a
 * roofline sits over the posts; a small gold keystone stands for Secure.
 *
 * - size < 28 uses the small-size variant (no keystone, heavier strokes) -
 *   the size check showed the keystone blurs at 16-20 px.
 * - tone "brand" (violet gradient), "mono" (currentColor tile) or
 *   "reverse" (white tile, violet strokes).
 *
 * Decorative by default; pass `title` when the mark stands alone as a link.
 */
export default function BrandMark({ size = 34, tone = "brand", title, className }) {
  const gradientId = `hm-mark-${useId().replace(/:/g, "")}`;
  const small = size < 28;
  const tile =
    tone === "mono" ? "currentColor" : tone === "reverse" ? "#fff" : `url(#${gradientId})`;
  const stroke = tone === "reverse" ? "#0a5640" : "#fff";
  const keystone = tone === "mono" ? "#fff" : "#f2b33d";

  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role={title ? "img" : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : "true"}
      focusable="false"
    >
      {tone === "brand" && (
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#14946d" />
            <stop offset="1" stopColor="#0a5640" />
          </linearGradient>
        </defs>
      )}
      <rect width="48" height="48" rx={small ? 12 : 13} fill={tile} />
      {small ? (
        <g fill="none" stroke={stroke} strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 23 24 11l14 12" />
          <path d="M15 22v16M33 22v16M15 30h18" />
        </g>
      ) : (
        <>
          <g fill="none" stroke={stroke} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11.5 22.5 24 12l12.5 10.5" />
            <path d="M15.5 21v16M32.5 21v16M15.5 28.5h17" />
          </g>
          <circle cx="24" cy="21.2" r="2.4" fill={keystone} />
        </>
      )}
    </svg>
  );
}

/** Mark + HOMLYO wordmark. */
export function BrandLogo({ size = 34, tone = "brand", className = "" }) {
  return (
    <span className={`hm-logo ${className}`.trim()}>
      <BrandMark size={size} tone={tone} />
      <span>HOMLYO</span>
    </span>
  );
}
