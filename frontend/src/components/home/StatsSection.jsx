import { useCountUp } from "../../hooks/useCountUp";
import { useScrollReveal } from "../../hooks/useScrollReveal";

/**
 * Stats band with count-up. All four figures are properties of the
 * platform itself (not invented usage metrics):
 *  - 24 hours/day monitoring
 *  - 3 security plan tiers (basic / standard / premium)
 *  - 5 verification checkpoints in the legal review
 *  - 100% of payments verified server-side
 */
const STATS = [
  { end: 24, suffix: "/7", label: "Property monitoring, every hour of the day" },
  { end: 3, suffix: "", label: "Security plan tiers to choose from" },
  { end: 5, suffix: "-step", label: "Legal document verification process" },
  { end: 100, suffix: "%", label: "Payments verified on the server" },
];

function Stat({ end, suffix, label }) {
  const [value, ref] = useCountUp(end);
  return (
    <div ref={ref}>
      <div className="hm-stat__value">
        {value}
        {suffix}
      </div>
      <div className="hm-stat__label">{label}</div>
    </div>
  );
}

export default function StatsSection() {
  const ref = useScrollReveal();
  return (
    <section className="hm-section hm-stats" ref={ref}>
      <div className="hm-container">
        <div className="hm-stats__grid hm-reveal">
          {STATS.map((s) => (
            <Stat key={s.label} {...s} />
          ))}
        </div>
      </div>
    </section>
  );
}
