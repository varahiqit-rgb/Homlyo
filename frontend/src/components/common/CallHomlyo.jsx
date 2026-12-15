import { Phone } from "lucide-react";

import { HOMLYO_PHONE, HOMLYO_PHONE_HREF } from "../../constants/contact";

/**
 * "Call HOMLYO" link: a real tel: link, so a phone dials it in one tap.
 * The number never breaks across lines (it wraps as one unit).
 */
export default function CallHomlyo({ className = "", label = "Call HOMLYO", showLabel = true }) {
  return (
    <a
      className={`hm-call ${className}`.trim()}
      href={HOMLYO_PHONE_HREF}
      aria-label={`${label}: ${HOMLYO_PHONE.display}`}
    >
      <Phone size={16} aria-hidden="true" />
      {showLabel && <span className="hm-call__label">{label}</span>}
      <span className="hm-call__number">{HOMLYO_PHONE.display}</span>
    </a>
  );
}
