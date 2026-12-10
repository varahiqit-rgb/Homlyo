import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getProperties } from "../api/propertyApi";
import {
  EMPTY_FILTERS,
  PAGE_SIZE,
  appliedFilters,
  filtersToQuery,
  parseFilters,
  sanitizeFilters,
} from "../constants/finder";
import { asList } from "../utils/format";
import { clearPendingSearch, peekPendingQueryString } from "../utils/propertySearch";

/** Filters for a page that just opened: its URL first, else a search stashed
 * before sign-in (homepage hero, category cards, a shared link). */
const initialFilters = (keys) => {
  if (typeof window === "undefined") return { ...EMPTY_FILTERS };
  const search = window.location.search;
  const parsed = parseFilters(search && search !== "?" ? search : peekPendingQueryString());
  if (!keys) return parsed;
  // A page that shows only some filters must not apply the others invisibly.
  return Object.fromEntries(
    Object.entries(parsed).map(([k, v]) => [k, keys.includes(k) ? v : ""])
  );
};

/**
 * Server-side listing search shared by the Property Finder and the
 * dashboard Marketplace.
 *
 * - The filters live in the page URL (?category=rent&min_price=...), so
 *   refresh, bookmarks and shared links keep the selection. The URL is
 *   updated with replaceState, so it never adds history entries.
 * - Every filter is sent to the API, which applies its own visibility
 *   rules; the client only narrows what it may already see.
 * - Out-of-order responses are discarded; typing is debounced.
 */
export default function useListingSearch({
  baseParams = null,
  pageSize = PAGE_SIZE,
  syncUrl = true,
  keys = null,
} = {}) {
  const [filters, setFilters] = useState(() => initialFilters(keys));

  // The stash has been read into state; forget it so it can't resurface.
  useEffect(() => {
    clearPendingSearch();
  }, []);

  useEffect(() => {
    if (!syncUrl || typeof window === "undefined") return;
    const qs = filtersToQuery(filters);
    const next = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    if (next !== `${window.location.pathname}${window.location.search}`) {
      try {
        window.history.replaceState(window.history.state, "", next);
      } catch {
        /* ignore - e.g. sandboxed iframe */
      }
    }
  }, [filters, syncUrl]);

  /** Change some filters; any change except paging returns to page 1. */
  const update = useCallback((patch) => {
    setFilters((f) => sanitizeFilters({ ...f, ...patch, page: "" }));
  }, []);

  const setPage = useCallback((n) => {
    setFilters((f) => ({ ...f, page: n > 1 ? String(n) : "" }));
  }, []);

  /** Clear every filter but keep the category tab and the sort order. */
  const clearFilters = useCallback(() => {
    setFilters((f) => ({ ...EMPTY_FILTERS, category: f.category, ordering: f.ordering }));
  }, []);

  const query = useMemo(
    () => filtersToQuery(appliedFilters(filters), { ...(baseParams || {}), page_size: pageSize }),
    [filters, baseParams, pageSize]
  );

  const [result, setResult] = useState({ status: "loading", items: [], count: 0, error: "" });
  const [reloadKey, setReloadKey] = useState(0);
  const settled = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setResult((r) => ({ ...r, status: "loading", error: "" }));
    const timer = setTimeout(async () => {
      try {
        const data = await getProperties(query);
        if (cancelled) return;
        const rows = asList(data);
        settled.current = true;
        setResult({
          status: "ready",
          items: rows,
          count: typeof data?.count === "number" ? data.count : rows.length,
          error: "",
        });
      } catch (err) {
        if (cancelled) return;
        // A page number beyond the last page (e.g. an old link): page 1.
        if (err?.status === 404 && /(^|&)page=/.test(query)) {
          setFilters((f) => ({ ...f, page: "" }));
          return;
        }
        setResult({
          status: "error",
          items: [],
          count: 0,
          error: err?.message || "Unable to load properties. Please try again.",
        });
      }
    }, settled.current ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  return {
    filters,
    update,
    setPage,
    clearFilters,
    reload,
    ...result,
    page: Number(filters.page || 1),
    pageCount: Math.max(1, Math.ceil(result.count / pageSize)),
    pageSize,
  };
}
