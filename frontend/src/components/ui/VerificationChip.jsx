import { Clock3 } from "lucide-react";

import { stateInfo } from "../../utils/verificationStatus";
import { STATE_ICON } from "./verificationIcons";
import "./VerificationChip.css";


/**
 * Property Verification status chip - icon + text, never colour alone.
 * `stateKey` comes from verificationState() (utils/verificationStatus), so
 * owners, reviewers and admins see the same words for the same backend state.
 */
export default function VerificationChip({ stateKey }) {
  const info = stateInfo(stateKey);
  const Icon = STATE_ICON[stateKey] || Clock3;
  return (
    <span className={`vf-chip vf-chip--${info.tone}`}>
      <Icon size={13} aria-hidden="true" /> {info.label}
    </span>
  );
}
