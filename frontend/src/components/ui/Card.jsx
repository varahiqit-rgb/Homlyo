/** Standard content card with an optional header + "view all" link. */
export default function Card({ title, action, children, className = "", ...rest }) {
  return (
    <section className={`ap-card ${className}`} {...rest}>
      {(title || action) && (
        <div className="ap-card__head">
          {title && <h2>{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** "View all" style text button for card headers. */
export function CardLink({ children, onClick }) {
  return (
    <button type="button" className="ap-card__link" onClick={onClick}>
      {children}
    </button>
  );
}

export function StatCard({ icon: Icon, tone = "blue", value, label }) {
  return (
    <div className="ap-stat">
      <div className={`ap-stat__icon ${tone}`}>
        {Icon ? <Icon size={20} /> : null}
      </div>
      <div className="ap-stat__value">{value}</div>
      <div className="ap-stat__label">{label}</div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="ap-pagehead">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="ap-pagehead__actions">{actions}</div>}
    </div>
  );
}
