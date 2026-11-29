import { useEffect, useRef } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, MinusCircle, X } from "lucide-react";

import { ListSkeleton, EmptyState, ErrorState } from "../components/ui/States";
import { errorMessageFrom } from "../utils/apiErrors";

/** Data table. `columns`: [{ key, label, render?(row), className?, hideSm? }] */
export function AdminTable({ columns, rows, onRowClick, rowKey = "id", caption }) {
  const cls = (c) => `${c.className || ""}${c.hideSm ? " adm-hide-sm" : ""}`;
  return (
    <div className="ap-table-wrap">
      <table className="ap-table adm-table">
        {caption && <caption className="hm-visually-hidden">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cls(c)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row[rowKey]}
              className={onRowClick ? "is-clickable" : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
            >
              {columns.map((c) => (
                <td key={c.key} className={cls(c)}>
                  {c.render ? c.render(row) : row[c.key] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Loading / error / empty handling around a paginated DRF list. */
export function ListBody({ query, empty, children }) {
  if (query.status === "loading" && !query.data) return <ListSkeleton rows={6} />;
  if (query.status === "error") {
    return <ErrorState message={errorMessageFrom(query.error)} onRetry={query.reload} />;
  }
  const rows = query.data?.results || [];
  if (!rows.length) {
    return <EmptyState title={empty?.title || "Nothing here yet"} message={empty?.message} />;
  }
  return children(rows);
}

export function Pagination({ page, count, pageSize = 20, onChange }) {
  if (!count) return null;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, count);
  return (
    <nav className="adm-pager" aria-label="Pagination">
      <span>
        {first}–{last} of {count}
      </span>
      <div className="adm-pager__btns">
        <button
          className="hm-btn hm-btn--ghost"
          onClick={() => onChange(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft size={16} /> Prev
        </button>
        <button
          className="hm-btn hm-btn--ghost"
          onClick={() => onChange(page + 1)}
          disabled={page >= pages}
          aria-label="Next page"
        >
          Next <ChevronRight size={16} />
        </button>
      </div>
    </nav>
  );
}

/** Right-hand detail panel. Escape or a click on the backdrop closes it. */
export function Drawer({ open, title, subtitle, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="adm-drawer-scrim"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside
        className="adm-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={ref}
      >
        <header className="adm-drawer__head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="adm-drawer__close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className="adm-drawer__body">{children}</div>
      </aside>
    </div>
  );
}

export function KeyValues({ items }) {
  return (
    <dl className="adm-kv">
      {items.map(([label, value]) => (
        <div key={label} style={{ display: "contents" }}>
          <dt>{label}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Check({ ok, yes = "Yes", no = "No" }) {
  return ok ? (
    <span className="adm-check is-yes">
      <CheckCircle2 size={14} /> {yes}
    </span>
  ) : (
    <span className="adm-check is-no">
      <MinusCircle size={14} /> {no}
    </span>
  );
}

export function Tabs({ tabs, active, onChange }) {
  return (
    <div className="adm-tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={active === t.key}
          className={`adm-tab${active === t.key ? " is-active" : ""}`}
          onClick={() => onChange(t.key)}
        >
          {t.label}
          {t.count != null && <span className="adm-tab__count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Bars({ rows, labelKey = "label", valueKey = "count" }) {
  if (!rows.length) return <p className="adm-note">No data for this period.</p>;
  const max = Math.max(1, ...rows.map((r) => Number(r[valueKey]) || 0));
  return (
    <div className="adm-bars">
      {rows.map((r) => (
        <div className="adm-bar" key={r[labelKey]}>
          <span>{r[labelKey] || "—"}</span>
          <div className="adm-bar__track" aria-hidden="true">
            <div
              className="adm-bar__fill"
              style={{ width: `${((Number(r[valueKey]) || 0) / max) * 100}%` }}
            />
          </div>
          <span className="adm-bar__value">{r[valueKey]}</span>
        </div>
      ))}
    </div>
  );
}

export function Alert({ tone = "error", children }) {
  if (!children) return null;
  return (
    <div className={`hm-alert hm-alert--${tone}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}
