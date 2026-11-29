import { IconCheckCircle } from "./icons";

// Trust indicators — taken from the "Why choose SecureMyProperty" strip in
// the platform flow reference. Product-accurate, no invented numbers.
const ITEMS = [
  "Verified & Trusted Platform",
  "Legal & Secure Transactions",
  "Expert Professionals & Support",
  "Transparent Process & Reporting",
];

export default function TrustBar() {
  return (
    <div className="hm-trust">
      <div className="hm-container hm-trust__row">
        {ITEMS.map((label) => (
          <span className="hm-trust__item" key={label}>
            <IconCheckCircle /> {label}
          </span>
        ))}
      </div>
    </div>
  );
}
