import { useEffect, useRef, useState } from "react";
import { Building2, Check, ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";

import PropertyImage from "../../ui/PropertyImage";
import { amenityLabel } from "../../../constants/listingForm";

/** Cover + gallery photos with thumbnails; floor plans are shown separately. */
export function PropertyGallery({ property }) {
  const photos = [
    ...(property.image ? [{ id: "cover", image: property.image, image_sources: property.image_sources, caption: "" }] : []),
    ...(property.gallery || []).filter((g) => g.kind === "photo"),
  ];
  const [index, setIndex] = useState(0);
  const [full, setFull] = useState(false);
  const swipe = useSwipe((d) => setIndex((i) => (i + d + photos.length) % photos.length));
  const current = photos[Math.min(index, photos.length - 1)];

  if (!current) {
    return (
      <div className="pd-media pd-media--empty">
        <Building2 size={40} aria-hidden="true" />
        <span>No photos yet</span>
      </div>
    );
  }
  const step = (d) => setIndex((i) => (i + d + photos.length) % photos.length);
  return (
    <div className="pd-gallery">
      <div className="pd-media" {...(photos.length > 1 ? swipe : {})}>
        <PropertyImage
          property={{ ...current, title: current.caption || `${property.title} - photo ${index + 1}` }}
          priority={index === 0}
          sizes="(max-width: 900px) 100vw, 60vw"
        />
        <button type="button" className="pd-gallery__full" onClick={() => setFull(true)} aria-label="View photos full screen">
          <Maximize2 size={16} aria-hidden="true" /> <span>Full screen</span>
        </button>
        {photos.length > 1 && (
          <>
            <button type="button" className="pd-gallery__nav pd-gallery__nav--prev" onClick={() => step(-1)}
              aria-label="Previous photo"><ChevronLeft size={20} /></button>
            <button type="button" className="pd-gallery__nav pd-gallery__nav--next" onClick={() => step(1)}
              aria-label="Next photo"><ChevronRight size={20} /></button>
            <span className="pd-gallery__count" aria-live="polite">{index + 1} / {photos.length}</span>
          </>
        )}
      </div>
      {photos.length > 1 && (
        <ul className="pd-gallery__thumbs" aria-label="Photos">
          {photos.map((ph, i) => (
            <li key={ph.id}>
              <button type="button" className={i === index ? "is-active" : ""} aria-current={i === index}
                aria-label={`Show photo ${i + 1}`} onClick={() => setIndex(i)}>
                <PropertyImage property={{ ...ph, title: "" }} sizes="120px" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {full && (
        <Lightbox photos={photos} index={index} setIndex={setIndex} title={property.title} onClose={() => setFull(false)} />
      )}
    </div>
  );
}

/** Horizontal swipe (touch or pen) of more than 40px: d = +1 next, -1 previous. */
function useSwipe(onSwipe) {
  const start = useRef(null);
  return {
    onPointerDown: (e) => {
      if (e.pointerType === "mouse") return;
      start.current = { x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const dx = e.clientX - s.x;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - s.y)) onSwipe(dx < 0 ? 1 : -1);
    },
    onPointerCancel: () => {
      start.current = null;
    },
  };
}

function Lightbox({ photos, index, setIndex, title, onClose }) {
  const closeRef = useRef(null);
  const step = (d) => setIndex((i) => (i + d + photos.length) % photos.length);
  const swipe = useSwipe(step);
  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") setIndex((i) => (i + 1) % photos.length);
      else if (e.key === "ArrowLeft") setIndex((i) => (i - 1 + photos.length) % photos.length);
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [onClose, photos.length, setIndex]);
  const ph = photos[index];
  return (
    <div className="pd-lightbox" role="dialog" aria-modal="true" aria-label={`${title}: photo ${index + 1} of ${photos.length}`}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <button ref={closeRef} type="button" className="pd-lightbox__close" onClick={onClose} aria-label="Close full screen"><X size={22} /></button>
      <figure className="pd-lightbox__stage" {...swipe}>
        <PropertyImage key={ph.id} property={{ ...ph, title: ph.caption || `${title} - photo ${index + 1}` }} sizes="100vw" priority />
        {ph.caption && <figcaption>{ph.caption}</figcaption>}
      </figure>
      {photos.length > 1 && (
        <>
          <button type="button" className="pd-lightbox__nav pd-lightbox__nav--prev" onClick={() => step(-1)} aria-label="Previous photo"><ChevronLeft size={28} /></button>
          <button type="button" className="pd-lightbox__nav pd-lightbox__nav--next" onClick={() => step(1)} aria-label="Next photo"><ChevronRight size={28} /></button>
          <span className="pd-lightbox__count" aria-live="polite">{index + 1} / {photos.length}</span>
        </>
      )}
    </div>
  );
}

export function FloorPlans({ property }) {
  const plans = (property.gallery || []).filter((g) => g.kind === "floor_plan");
  if (!plans.length) return null;
  return (
    <div className="pd-plans">
      {plans.map((p, i) => (
        <figure key={p.id}>
          <PropertyImage property={{ ...p, title: p.caption || `Floor plan ${i + 1}` }}
            sizes="(max-width: 900px) 100vw, 50vw" />
          {p.caption && <figcaption>{p.caption}</figcaption>}
        </figure>
      ))}
    </div>
  );
}

export function Amenities({ property }) {
  const list = property.amenities || [];
  if (!list.length && !property.nearby_facilities) return null;
  return (
    <>
      {list.length > 0 && (
        <ul className="pd-amen">
          {list.map((a) => (
            <li key={a}><Check size={14} aria-hidden="true" /> {amenityLabel(a)}</li>
          ))}
        </ul>
      )}
      {property.nearby_facilities && (
        <p className="pd-nearby"><strong>Nearby:</strong> {property.nearby_facilities}</p>
      )}
    </>
  );
}
