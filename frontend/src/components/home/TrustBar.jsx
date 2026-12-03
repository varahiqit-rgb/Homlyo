import { IconCheckCircle } from "./icons";

// Trust indicators — taken from the "Why choose SecureMyProperty" strip in
// the platform flow reference. Product-accurate, no invented numbers.
// `short` is shown on phones, where all four sit side by side in one row;
// the full label stays in the page for screen readers at every width.
const ITEMS = [
  { label: "Verified & Trusted Platform", short: "Verified & Trusted" },
  { label: "Legal & Secure Transactions", short: "Legal & Secure" },
  { label: "Expert Professionals & Support", short: "Expert Support" },
  { label: "Transparent Process & Reporting", short: "Transparent Process" },
];

export default function TrustBar() {
  return (
    <div className="hm-trust">
      <ul className="hm-container hm-trust__row" aria-label="Why HOMLYO">
        {ITEMS.map(({ label, short }) => (
          <li className="hm-trust__item" key={label}>
            <IconCheckCircle />
            <span className="hm-trust__label">{label}</span>
            <span className="hm-trust__short" aria-hidden="true">
              {short}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
