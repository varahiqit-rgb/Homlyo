import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";

import { MAX_Z, MIN_Z, TILE, fitView, groupPins, latToY, lngToX, tileSrc, xToLng, yToLat } from "./geo";
import "./map.css";

// ============================================================
// Lightweight OpenStreetMap viewer - no library. Web-Mercator tile maths,
// fit-to-points, drag to pan, pinch, +/- and keyboard. Pins are buttons, so
// the map is usable with a keyboard and screen reader. Pins that would cover
// each other share one numbered pin: it zooms in, or lists them when they are
// at the same spot. A tile that fails leaves only its own square blank; if
// none load (offline, CSP) the pins stay on a plain grid with a retry.
//
// onPick(lat, lng, zoom): pick mode - tap the map or drag the pin.
//
// Attribution "© OpenStreetMap contributors" is always shown, as the OSM
// tile usage policy requires.
// ============================================================

const FAN_ROWS = 5;
const near = (a, b) => a && b && Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;

export default function OsmMap({ points = [], selectedId = null, onSelect, onPick, height = 480, label = "Map" }) {
  const box = useRef(null);
  const [size, setSize] = useState({ w: 800, h: height });
  const [view, setView] = useState(null);
  const [ready, setReady] = useState(false); // the box has been measured
  const [failed, setFailed] = useState(() => new Set());
  const [fanned, setFanned] = useState(null);
  const [pinAt, setPinAt] = useState(null); // pin position while it is dragged
  const drag = useRef(null);
  const touches = useRef(new Map());
  const pinch = useRef(0);
  const lastPick = useRef(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => setSize({ w: el.clientWidth || 800, h: el.clientHeight || height });
    measure();
    setReady(true);
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  const key = points.map((p) => `${p.id}:${p.lat},${p.lng}`).join("|");
  useEffect(() => {
    if (!ready) return;
    if (onPick && view) {
      // In pick mode, keep the user's view when they placed the pin here;
      // go to it when it came from elsewhere (device location, typed numbers).
      const p = points[0];
      if (p && !near(p, lastPick.current)) setView({ lat: p.lat, lng: p.lng, zoom: Math.max(view.zoom, 14) });
      return;
    }
    setFanned(null);
    setView(fitView(points, size.w, size.h));
    // Refit only when the set of points changes, not on every resize.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);

  // Back online: ask again for the tiles that failed.
  const retryTiles = useCallback(() => setFailed(new Set()), []);
  useEffect(() => {
    window.addEventListener("online", retryTiles);
    return () => window.removeEventListener("online", retryTiles);
  }, [retryTiles]);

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
  const tilesOk = !tiles.length || tiles.some((t) => !failed.has(t.src));

  // In pick mode there is only the one pin, never a group.
  const groups = useMemo(() => groupPins(points, z), [points, z]);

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

  const openGroup = (g, id) => {
    const at = g.items.map((p) => [lngToX(p.lng, MAX_Z), latToY(p.lat, MAX_Z)]);
    const span = (i) => Math.max(...at.map((c) => c[i])) - Math.min(...at.map((c) => c[i]));
    // Zooming in can't separate them: list them instead.
    if (z >= MAX_Z || (span(0) < 44 && span(1) < 30)) {
      setFanned(fanned === id ? null : id);
      return;
    }
    const fit = fitView(g.items, size.w, size.h);
    setView({ ...fit, zoom: Math.min(MAX_Z, Math.max(z + 1, fit.zoom)) });
  };

  const pinchSpan = () => {
    const [a, b] = [...touches.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const onPointerDown = (e) => {
    const pin = onPick && e.target.closest(".om__pin") ? points[0] : null;
    if (e.target.closest("button") && !pin) return;
    if (e.isPrimary) touches.current.clear();
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (touches.current.size === 2) {
      // A second finger: pinch, not a drag or a tap.
      drag.current = null;
      setPinAt(null);
      pinch.current = pinchSpan();
      return;
    }
    if (touches.current.size > 2) return;
    drag.current = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pin };
  };
  const onPointerMove = (e) => {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2) {
      const ratio = pinchSpan() / (pinch.current || 1);
      if (ratio > 1.5 || ratio < 0.67) {
        zoomBy(ratio > 1 ? 1 : -1);
        pinch.current = pinchSpan();
      }
      return;
    }
    if (!drag.current) return;
    if (drag.current.pin) {
      setPinAt(draggedPin(drag.current, e));
      return;
    }
    const dx = drag.current.x - e.clientX;
    const dy = drag.current.y - e.clientY;
    drag.current = { ...drag.current, x: e.clientX, y: e.clientY };
    panBy(dx, dy);
  };
  /** Where a dragged pin's tip now points. */
  const draggedPin = (d, e) => ({
    lat: yToLat(latToY(d.pin.lat, z) + e.clientY - d.sy, z),
    lng: xToLng(lngToX(d.pin.lng, z) + e.clientX - d.sx, z),
  });
  const pick = (lat, lng) => {
    lastPick.current = { lat, lng };
    onPick(lat, lng, z);
  };
  const onPointerUp = (e) => {
    touches.current.delete(e.pointerId);
    const d = drag.current;
    drag.current = null;
    if (d?.pin) {
      setPinAt(null);
      if (e.type === "pointerup" && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) >= 3) {
        const at = draggedPin(d, e);
        pick(at.lat, at.lng);
      }
      return;
    }
    // A click (not a drag) places the pin in pick mode.
    if (onPick && d && e?.type === "pointerup" && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) {
      const r = box.current.getBoundingClientRect();
      pick(yToLat(top + (e.clientY - r.top), z), xToLng(left + (e.clientX - r.left), z));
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
    else if (onPick && e.key === "Enter" && e.target === e.currentTarget) {
      e.preventDefault();
      pick(v.lat, v.lng);
    }
  };

  const renderPin = (p, x, y) => {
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
        {tiles.filter((t) => !failed.has(t.src)).map((t) => (
          <img
            key={t.k}
            className="om__tile"
            src={t.src}
            alt=""
            draggable={false}
            style={{ left: t.l, top: t.t }}
            onError={() => setFailed((s) => new Set(s).add(t.src))}
          />
        ))}
        {groups.map((g) => {
          const p = g.items[0];
          const x = (pinAt ? lngToX(pinAt.lng, z) : g.x) - left;
          const y = (pinAt ? latToY(pinAt.lat, z) : g.y) - top;
          if (x < -40 || y < -40 || x > size.w + 40 || y > size.h + 40) return null;
          if (g.items.length === 1) return renderPin(p, x, y);
          const id = g.items.map((m) => m.id).join();
          const open = fanned === id;
          // Rows go up from the group, or down when it is near the top edge.
          const rows = Math.min(FAN_ROWS, g.items.length);
          const dir = y - (rows + 1) * 36 < 0 ? 1 : -1;
          const cols = Math.ceil(g.items.length / FAN_ROWS);
          return (
            <Fragment key={id}>
              <button
                type="button"
                className={`om__pin om__pin--group${g.items.some((m) => m.id === selectedId) ? " is-on" : ""}`}
                style={{ left: x, top: y }}
                onClick={() => openGroup(g, id)}
                aria-expanded={open}
                aria-label={`${g.items.length} properties here: ${open ? "hide" : "show"} them`}
              >
                {g.items.length}
              </button>
              {open && g.items.map((m, i) => renderPin(
                m,
                x + (Math.floor(i / FAN_ROWS) - (cols - 1) / 2) * 88,
                y + dir * ((i % FAN_ROWS) + 1) * 36,
              ))}
            </Fragment>
          );
        })}
      </div>
      <div className="om__zoom">
        <button type="button" onClick={() => zoomBy(1)} disabled={z >= MAX_Z} aria-label="Zoom in"><Plus size={18} /></button>
        <button type="button" onClick={() => zoomBy(-1)} disabled={z <= MIN_Z} aria-label="Zoom out"><Minus size={18} /></button>
      </div>
      <p className="om__attr">
        {tilesOk ? (
          <>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors</>
        ) : (
          <>
            Map images unavailable; pins are shown on a grid.{" "}
            <button type="button" className="om__retry" onClick={retryTiles}>Try again</button>
          </>
        )}
      </p>
    </div>
  );
}
