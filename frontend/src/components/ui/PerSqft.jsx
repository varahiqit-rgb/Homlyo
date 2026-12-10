import { memo, useEffect, useId, useRef, useState } from "react";
import { Info } from "lucide-react";

import { PER_SQFT_EXPLAINER, formatPricePerSqft, pricePerSqft } from "../../utils/pricePerSqft";
import "./PerSqft.css";

/**
 * This listing's own price per sq.ft, with an (i) button that explains
 * what the figure means. Renders nothing when the rate can't be worked
 * out (no area, or a purpose without a meaningful rate).
 *
 *   <PerSqft property={p} />                 compact chip (cards)
 *   <PerSqft property={p} variant="large" /> property page price block
 */
function PerSqft({ property, variant = "chip", className = "" }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  if (!pricePerSqft(property)) return null;
  const text = formatPricePerSqft(property);

  return (
    <span ref={ref} className={`psf psf--${variant} ${className}`.trim()}>
      <span className="psf__value">{text}</span>
      <button
        type="button"
        className="psf__info"
        aria-label="What is price per sq.ft?"
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <Info size={variant === "large" ? 15 : 13} aria-hidden="true" />
      </button>
      {open && (
        <span id={id} role="note" className="psf__pop">
          <strong>What is price per sq.ft?</strong>
          {PER_SQFT_EXPLAINER}
        </span>
      )}
    </span>
  );
}

export default memo(PerSqft);

/**
 * "What does price per sq.ft mean?" panel: the worked sum for THIS listing
 * and where else the rate appears. Nothing renders without a rate.
 */
export function PerSqftExplainer({ property, onAreaClick }) {
  const r = pricePerSqft(property);
  if (!r) return null;
  const area = Number(property.area).toLocaleString("en-IN");
  const price = Number(property.price).toLocaleString("en-IN");
  const place = property.locality || property.city;
  return (
    <div className="psf-explain">
      <span className="psf-explain__icon" aria-hidden="true"><Info size={20} /></span>
      <div>
        <h3>Price per sq.ft for this property: {formatPricePerSqft(property)}</h3>
        <span className="psf-explain__calc">
          ₹{price}{r.perMonth ? " a month" : ""} ÷ {area} sq.ft = {formatPricePerSqft(property)}
        </span>
        <p>{PER_SQFT_EXPLAINER}</p>
        <ul>
          <li>You’ll see each listing’s own rate on every property card, on this page, in Compare and under “Similar”.</li>
          <li>
            {place ? <>Typical asking rates for {place} are on the </> : <>Typical asking rates by locality are on the </>}
            {onAreaClick ? (
              <button type="button" className="st-link" onClick={onAreaClick}>area page</button>
            ) : (
              "area page"
            )}
            {" "}— a rate far above or below the area’s range is worth asking about.
          </li>
          {r.perMonth && <li>For rentals the rate is the monthly rent per sq.ft.</li>}
        </ul>
      </div>
    </div>
  );
}
