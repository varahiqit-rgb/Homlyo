import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";

import { MAX_Z, MIN_Z, TILE, fitView, latToY, lngToX, tileSrc, xToLng, yToLat } from "./geo";
import "./map.css";

// ============================================================
// Lightweight OpenStreetMap viewer - no library. Web-Mercator tile maths,
// fit-to-points, drag to pan, +/- and keyboard. Pins are buttons, so the
// map is usable with a keyboard and screen reader. If tiles are blocked
// (offline, CSP) the pins still render on a plain grid.
//
// Attribution "© OpenStreetMap contributors" is always shown, as the OSM
// tile usage policy requires.
// ============================================================

export default function OsmMap({ points = [], selectedId = null, onSelect, onPick, height = 480, label = "Map" }) {
  const box = useRef(null);
  const [size, setSize] = useState({ w: 800, h: height });
  const [view, setView] = useState(null);
  const [tilesOk, setTilesOk] = useState(true);
  const drag = useRef(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => setSize({ w: el.clientWidth || 800, h: el.clientHeight || height });
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  const key = points.map((p) => `${p.id}:${p.lat},${p.lng}`).join("|");
  useEffect(() => {
    // In pick mode, keep the user's view once they've started placing a pin.
    if (onPick && view) return;
    setView(fitView(points, size.w, size.h));
    // Refit only when the set of points changes, not on every resize.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const v = view || fitView(points, size.w, size.h);
  const z = v.zoom;
  const cx = lngToX(v.lng, z);
  const cy = latToY(v.lat, z);
  const left = cx - size.w / 2;
  const top = cy - size.h / 2;

  const tiles = useMemo(() => {
    const out = [];
    const n = 2 ** z;
    const x0 = Math.floor(left / TILE);
    const y0 = Math.floor(top / TILE);
    const x1 = Math.floor((left + size.w) / TILE);
    const y1 = Math.floor((top + size.h) / TILE);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        if (y < 0 || y >= n) continue;
        const wx = ((x % n) + n) % n;
        out.push({ k: `${z}/${x}/${y}`, src: tileSrc(z, wx, y), l: x * TILE - left, t: y * TILE - top });
      }
    }
    return out;
  }, [z, left, top, size.w, size.h]);

  const zoomBy = useCallback((d) => setView((cur) => {
    const c = cur || v;
    return { ...c, zoom: Math.min(MAX_Z, Math.max(MIN_Z, c.zoom + d)) };
  }), [v]);

  const panBy = useCallback((dx, dy) => setView((cur) => {
    const c = cur || v;
    const nx = lngToX(c.lng, c.zoom) + dx;
    const ny = latToY(c.lat, c.zoom) + dy;
    return { ...c, lng: xToLng(nx, c.zoom), lat: yToLat(ny, c.zoom) };
  }), [v]);

  const onPointerDown = (e) => {
    if (e.target.closest("button")) return;
    drag.current = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const dx = drag.current.x - e.clientX;
    const dy = drag.current.y - e.clientY;
    drag.current = { ...drag.current, x: e.clientX, y: e.clientY };
    panBy(dx, dy);
  };
  const onPointerUp = (e) => {
    const d = drag.current;
    drag.current = null;
    // A click (not a drag) places the pin in pick mode.
    if (onPick && d && e?.type === "pointerup" && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) {
      const r = box.current.getBoundingClientRect();
      onPick(yToLat(top + (e.clientY - r.top), z), xToLng(left + (e.clientX - r.left), z));
    }
  };
  const onKeyDown = (e) => {
    const step = 80;
    const map = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (map[e.key]) {
      e.preventDefault();
      panBy(...map[e.key]);
    } else if (e.key === "+" || e.key === "=") zoomBy(1);
    else if (e.key === "-") zoomBy(-1);
    else if (onPick && e.key === "Enter") {
      e.preventDefault();
      onPick(v.lat, v.lng);
    }
  };

  return (
    <div className={`om${tilesOk ? "" : " om--notiles"}`} style={{ height }}>
      <div
        ref={box}
        className="om__viewport"
        role="application"
        aria-label={`${label}. Use arrow keys to move and plus or minus to zoom.${onPick ? " Press Enter to place the pin at the centre." : ""}`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        {tilesOk && tiles.map((t) => (
          <img
            key={t.k}
            className="om__tile"
            src={t.src}
            alt=""
            draggable={false}
            style={{ left: t.l, top: t.t }}
            onError={() => setTilesOk(false)}
          />
        ))}
        {points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).map((p) => {
          const x = lngToX(p.lng, z) - left;
          const y = latToY(p.lat, z) - top;
          if (x < -40 || y < -40 || x > size.w + 40 || y > size.h + 40) return null;
          const on = p.id === selectedId;
          return (
            <button
              key={p.id}
              type="button"
              className={`om__pin${on ? " is-on" : ""}`}
              style={{ left: x, top: y }}
              onClick={() => onSelect?.(p.id)}
              aria-label={p.label}
              aria-pressed={on}
            >
              {p.short || ""}
            </button>
          );
        })}
      </div>
      <div className="om__zoom">
        <button type="button" onClick={() => zoomBy(1)} aria-label="Zoom in"><Plus size={18} /></button>
        <button type="button" onClick={() => zoomBy(-1)} aria-label="Zoom out"><Minus size={18} /></button>
      </div>
      <p className="om__attr">
        {tilesOk ? (
          <>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors</>
        ) : (
          "Map tiles unavailable; pins are shown on a grid."
        )}
      </p>
    </div>
  );
}
