import { ChevronLeft, ChevronRight } from "lucide-react";

import { pageWindow } from "./pageWindow";

export default function Pagination({ page, pageCount, onChange, label = "Pagination" }) {
  if (!pageCount || pageCount <= 1) return null;
  return (
    <nav className="ls-pager" aria-label={label}>
      <button
        type="button"
        className="ls-pager__btn"
        onClick={() => onChange(page - 1)}
        disabled={page <= 1}
        aria-label="Previous page"
      >
        <ChevronLeft size={16} aria-hidden="true" /> <span className="ls-pager__text">Previous</span>
      </button>
      <ol className="ls-pager__pages">
        {pageWindow(page, pageCount).map((p) =>
          typeof p === "string" ? (
            <li key={p} className="ls-pager__gap" aria-hidden="true">…</li>
          ) : (
            <li key={p}>
              <button
                type="button"
                className={`ls-pager__num${p === page ? " is-active" : ""}`}
                aria-current={p === page ? "page" : undefined}
                aria-label={`Page ${p}`}
                onClick={() => onChange(p)}
              >
                {p}
              </button>
            </li>
          )
        )}
      </ol>
      <button
        type="button"
        className="ls-pager__btn"
        onClick={() => onChange(page + 1)}
        disabled={page >= pageCount}
        aria-label="Next page"
      >
        <span className="ls-pager__text">Next</span> <ChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>
  );
}
