import { IconDocumentVerified, IconPropertySearch, IconShieldLock } from "./icons";
import { PROPERTY_SEARCH, SERVICE_NAMES } from "../../constants/serviceNames";

/**
 * The three HOMLYO values, in brand order, and the service each one stands
 * for. The hero, the services section and the footer all read from here so
 * the words, icons and order always match:
 *   Discover -> Property Finder       (house + magnifying glass)
 *   Verify   -> Property Verification (document with a check stamp)
 *   Secure   -> Property Protection   (shield with a lock)
 */
export const HOMLYO_VALUES = [
  { key: "discover", label: "Discover", service: PROPERTY_SEARCH, Icon: IconPropertySearch },
  { key: "verify", label: "Verify", service: SERVICE_NAMES.VERIFICATION, Icon: IconDocumentVerified },
  { key: "secure", label: "Secure", service: SERVICE_NAMES.PROTECTION, Icon: IconShieldLock },
];

/** "Discover · Verify · Secure" - for places that show the values as text. */
export const HOMLYO_VALUES_TEXT = HOMLYO_VALUES.map((v) => v.label).join(" · ");

export const valueFor = (key) => HOMLYO_VALUES.find((v) => v.key === key);
