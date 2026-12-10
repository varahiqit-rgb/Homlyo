import { LISTING_TABS } from "../../constants/finder";

/**
 * Marketplace category selector (All, Buy, Rent, Lease, Commercial,
 * Plots & Lands, New Projects, Gated Communities). Scrolls horizontally on
 * small screens instead of wrapping into several rows.
 */
export default function CategoryTabs({ value, onChange, label = "Property category", counts }) {
  return (
    <div className="ls-tabs" role="group" aria-label={label}>
      {LISTING_TABS.map((tab) => {
        const active = (value || "") === tab.key;
        const n = tab.key && counts ? counts[tab.key] : undefined;
        return (
          <button
            key={tab.key || "all"}
            type="button"
            className={`ls-tab${active ? " is-active" : ""}`}
            aria-pressed={active}
            onClick={() => onChange(tab.key)}
          >
            {tab.label}
            {typeof n === "number" && <span className="ls-tab__count">{n}</span>}
          </button>
        );
      })}
    </div>
  );
}
