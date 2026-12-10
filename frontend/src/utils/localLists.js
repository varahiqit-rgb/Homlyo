// ============================================================
// Device-local lists: Compare (max 4) and Recently viewed (max 12).
// Stored only in this browser (localStorage) - never sent anywhere. Each
// entry keeps a small snapshot so the lists render instantly; full data is
// always re-fetched from the API before anything is compared.
// ============================================================
import { useCallback, useEffect, useState } from "react";

export const COMPARE_KEY = "homlyo_compare";
export const RECENT_KEY = "homlyo_recently_viewed";
export const COMPARE_MAX = 4;
export const RECENT_MAX = 12;
const EVENT = "homlyo:local-lists";

const read = (key) => {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && Number.isInteger(x.id)) : [];
  } catch {
    return [];
  }
};

const write = (key, list) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage full / private mode - lists simply don't persist */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
};

export const snapshot = (p) => ({
  id: Number(p.id),
  title: String(p.title || "").slice(0, 120),
  city: p.city || "",
  locality: p.locality || "",
  price: p.price ?? null,
  purpose: p.purpose || "",
  property_type: p.property_type || "",
  image: typeof p.image === "string" ? p.image : null,
});

export const getCompare = () => read(COMPARE_KEY);
export const getRecent = () => read(RECENT_KEY);

/** Add or remove from Compare. Returns {ok, reason}. */
export const toggleCompare = (p) => {
  const list = getCompare();
  const id = Number(p.id);
  if (list.some((x) => x.id === id)) {
    write(COMPARE_KEY, list.filter((x) => x.id !== id));
    return { ok: true, added: false };
  }
  if (list.length >= COMPARE_MAX) return { ok: false, reason: `You can compare up to ${COMPARE_MAX} properties.` };
  write(COMPARE_KEY, [...list, snapshot(p)]);
  return { ok: true, added: true };
};

export const removeCompare = (id) => write(COMPARE_KEY, getCompare().filter((x) => x.id !== Number(id)));
export const clearCompare = () => write(COMPARE_KEY, []);

export const pushRecent = (p) => {
  if (!p || !Number.isInteger(Number(p.id))) return;
  const id = Number(p.id);
  write(RECENT_KEY, [snapshot(p), ...getRecent().filter((x) => x.id !== id)].slice(0, RECENT_MAX));
};
export const clearRecent = () => write(RECENT_KEY, []);

/** React hook: a live copy of one list, updated across components/tabs. */
export function useLocalList(key) {
  const [list, setList] = useState(() => (typeof window === "undefined" ? [] : read(key)));
  const refresh = useCallback(() => setList(read(key)), [key]);
  useEffect(() => {
    const onChange = (e) => {
      if (!e.detail || e.detail === key) refresh();
    };
    const onStorage = (e) => {
      if (e.key === key) refresh();
    };
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [key, refresh]);
  return list;
}
