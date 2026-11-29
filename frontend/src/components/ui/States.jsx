import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";

/**
 * Shared page states: loading skeletons, empty state, error state.
 * Every API-driven page uses these so the app feels consistent.
 */

export function Skeleton({ w = "100%", h = 16, r, style }) {
  return (
    <span
      className="ap-skel"
      style={{ display: "block", width: w, height: h, borderRadius: r, ...style }}
      aria-hidden="true"
    />
  );
}

/** A grid of card-shaped skeletons (properties, plans, orders...). */
export function CardSkeletonGrid({ count = 6 }) {
  return (
    <div className="ap-propgrid" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div className="ap-prop" key={i}>
          <Skeleton h={170} r={0} />
          <div className="ap-prop__body">
            <Skeleton w="70%" h={18} />
            <Skeleton w="45%" h={13} />
            <Skeleton w="35%" h={16} style={{ marginTop: 8 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Stacked list-row skeletons (activity, notifications, inspections...). */
export function ListSkeleton({ rows = 5 }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div className="ap-listrow" key={i}>
          <Skeleton w={36} h={36} r="50%" />
          <div className="ap-listrow__body">
            <Skeleton w="55%" h={14} />
            <Skeleton w="30%" h={11} style={{ marginTop: 6 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Stat-row skeleton. */
export function StatSkeleton({ count = 4 }) {
  return (
    <div className="ap-grid ap-grid--stats" aria-busy="true">
      {Array.from({ length: count }).map((_, i) => (
        <div className="ap-stat" key={i}>
          <Skeleton w={42} h={42} r={12} />
          <Skeleton w="50%" h={24} style={{ marginTop: 14 }} />
          <Skeleton w="70%" h={12} style={{ marginTop: 8 }} />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, message, action }) {
  const Icon = icon || Inbox;
  return (
    <div className="ap-state">
      <div className="ap-state__icon">
        <Icon size={26} />
      </div>
      <h3>{title}</h3>
      {message && <p>{message}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="ap-state ap-state--error" role="alert">
      <div className="ap-state__icon">
        <AlertTriangle size={26} />
      </div>
      <h3>Something went wrong</h3>
      <p>{message || "We couldn't load this right now. Please try again."}</p>
      {onRetry && (
        <button className="hm-btn hm-btn--ghost" onClick={onRetry}>
          <RefreshCw size={16} /> Try again
        </button>
      )}
    </div>
  );
}
