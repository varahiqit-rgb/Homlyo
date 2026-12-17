// Web-Mercator tile maths for OsmMap (pure functions).

// Tile source: OpenStreetMap by default (no key). VITE_MAP_TILE_URL can point
// at another tile server's template, e.g. https://tiles.example.com/{z}/{x}/{y}.png
// (a plain base URL gets "/{z}/{x}/{y}.png" appended). No cache-busting is
// added, so browsers reuse cached tiles (OSM tile usage policy).
export const TILE_URL = import.meta.env?.VITE_MAP_TILE_URL || "https://tile.openstreetmap.org";
export const tileSrc = (z, x, y, base = TILE_URL) =>
  base.includes("{z}")
    ? base.replace("{z}", z).replace("{x}", x).replace("{y}", y)
    : `${base.replace(/\/$/, "")}/${z}/${x}/${y}.png`;
export const TILE = 256;
export const MIN_Z = 4;
export const MAX_Z = 18;
const INDIA = { lat: 22.5, lng: 79, zoom: 4 };

export const lngToX = (lng, z) => ((lng + 180) / 360) * TILE * 2 ** z;
export const latToY = (lat, z) => {
  const s = Math.sin((Math.max(Math.min(lat, 85), -85) * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z;
};
export const xToLng = (x, z) => (x / (TILE * 2 ** z)) * 360 - 180;
export const yToLat = (y, z) => {
  const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};

/** Zoom + centre that fit every point in a w x h box. */
export function fitView(points, w, h) {
  const pts = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (!pts.length) return INDIA;
  if (pts.length === 1) return { lat: pts[0].lat, lng: pts[0].lng, zoom: 14 };
  for (let z = 16; z >= MIN_Z; z--) {
    const xs = pts.map((p) => lngToX(p.lng, z));
    const ys = pts.map((p) => latToY(p.lat, z));
    if (Math.max(...xs) - Math.min(...xs) <= w - 80 && Math.max(...ys) - Math.min(...ys) <= h - 80) {
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
      const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
      return { lat: yToLat(cy, z), lng: xToLng(cx, z), zoom: z };
    }
  }
  return INDIA;
}

/** Pins closer than this on screen (px) cover each other. */
const OVERLAP = { x: 44, y: 30 };

/**
 * Groups points whose pins would overlap at zoom `z`, so none is hidden
 * behind another. Each group sits at its members' centre.
 */
export function groupPins(points, z) {
  const groups = [];
  for (const p of points) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    const x = lngToX(p.lng, z);
    const y = latToY(p.lat, z);
    const g = groups.find((c) => Math.abs(c.x0 - x) < OVERLAP.x && Math.abs(c.y0 - y) < OVERLAP.y);
    if (g) {
      g.items.push(p);
      g.x += (x - g.x) / g.items.length;
      g.y += (y - g.y) / g.items.length;
    } else groups.push({ x0: x, y0: y, x, y, items: [p] });
  }
  return groups;
}

/** A link to the area around a point on openstreetmap.org (new tab). */
export const osmLink = (lat, lng, zoom = 16) =>
  `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${zoom}/${lat}/${lng}`;
