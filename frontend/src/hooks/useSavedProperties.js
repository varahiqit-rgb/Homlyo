import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { apiDelete, apiGet, apiPost } from "../api/api";
import { asList } from "../utils/format";

export const SAVED_ENDPOINT = "/api/dashboard/saved-properties/";

/**
 * The signed-in user's saved (bookmarked) listings, for the save toggle on
 * property cards. Loaded once per page (largest page the API allows), then
 * kept in step optimistically; a failed toggle reloads from the server.
 */
export default function useSavedProperties({ enabled = true } = {}) {
  const [rows, setRows] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      setRows(asList(await apiGet(`${SAVED_ENDPOINT}?page_size=100`)));
    } catch {
      setRows([]);
    }
  }, [enabled]);

  useEffect(() => {
    load();
  }, [load]);

  // property id -> saved-row id (needed to DELETE)
  const index = useMemo(() => {
    const m = new Map();
    rows.forEach((r) => m.set(r.property_id ?? r.property?.id, r.id));
    return m;
  }, [rows]);
  const indexRef = useRef(index);
  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  const toggle = useCallback(
    async (property) => {
      const rowId = indexRef.current.get(property.id);
      setBusyId(property.id);
      setError("");
      try {
        if (rowId) {
          setRows((prev) => prev.filter((r) => r.id !== rowId));
          await apiDelete(`${SAVED_ENDPOINT}${rowId}/`);
        } else {
          const created = await apiPost(SAVED_ENDPOINT, { property_id: property.id });
          setRows((prev) => [{ ...created, property_id: property.id }, ...prev]);
        }
      } catch (err) {
        setError(err?.message || "Couldn't update your saved properties.");
        load();
      } finally {
        setBusyId(null);
      }
    },
    [load]
  );

  const isSaved = useCallback((id) => index.has(id), [index]);

  return { isSaved, toggle, busyId, error, clearError: () => setError("") };
}
