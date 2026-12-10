import { safeSessionGet, safeSessionSet } from "../../utils/storage";

// Which kind of account the visitor picked on Login / Register. Kept for
// the tab only (and for Login <-> Register switches); the server decides
// nothing from it. An agent or builder uses the same account as everyone
// else, then completes a professional profile (RERA number + documents)
// that HOMLYO admins review before "Verified agent / builder" shows.
const ROLE_KEY = "homlyo_auth_role";

export const AGENT = "agent";
export const MEMBER = "member";

export function readAuthRole() {
  return safeSessionGet(ROLE_KEY) === AGENT ? AGENT : MEMBER;
}

export function rememberAuthRole(role) {
  safeSessionSet(ROLE_KEY, role === AGENT ? AGENT : MEMBER);
}
