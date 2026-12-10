// Web-Mercator tile maths for OsmMap (pure functions).

// Tile source. Production should set VITE_MAP_TILE_URL to a commercial
// provider's template, e.g. https://tiles.example.com/streets/{z}/{x}/{y}.png?key=...
// (a plain base URL gets "/{z}/{x}/{y}.png" appended).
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

/** A link to the area around a point on openstreetmap.org (new tab). */
export const osmLink = (lat, lng, zoom = 16) =>
  `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${zoom}/${lat}/${lng}`;
