import heroJpg from "../../assets/home-hero.jpg";
import hero640Avif from "../../assets/home-hero-640.avif";
import hero1024Avif from "../../assets/home-hero-1024.avif";
import hero640Webp from "../../assets/home-hero-640.webp";
import hero1024Webp from "../../assets/home-hero-1024.webp";

/**
 * The decorative house photo used by the Home hero, the auth screens and
 * the final call-to-action. AVIF (33 KB at 640px) / WebP sources with the
 * original JPEG (162 KB) as the fallback for older browsers.
 */
export default function HeroPicture({ priority = false, sizes = "100vw" }) {
  return (
    <picture>
      <source type="image/avif" srcSet={`${hero640Avif} 640w, ${hero1024Avif} 1024w`} sizes={sizes} />
      <source type="image/webp" srcSet={`${hero640Webp} 640w, ${hero1024Webp} 1024w`} sizes={sizes} />
      <img
        src={heroJpg}
        alt=""
        width="1024"
        height="1024"
        decoding="async"
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
      />
    </picture>
  );
}
