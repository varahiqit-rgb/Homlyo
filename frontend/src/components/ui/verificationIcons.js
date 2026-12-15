import { AlertTriangle, BadgeCheck, CircleSlash, Clock3, Send, XCircle } from "lucide-react";

/** Icon per Property Verification display state (utils/verificationStatus). */
export const STATE_ICON = {
  not_requested: CircleSlash,
  pending: Send,
  in_review: Clock3,
  needs_info: AlertTriangle,
  rejected: XCircle,
  approved: BadgeCheck,
};
