import { useCallback, useEffect, useState } from "react";

import { CHAT_CHANGED_EVENT, getChatUnread } from "../api/chatApi";
import usePolling from "./usePolling";

export const BADGE_POLL_MS = 30000;

/** Live Chat badge numbers, refreshed every 30 s while visible. */
export default function useChatUnread(enabled = true) {
  const [counts, setCounts] = useState(null);

  const refresh = useCallback(async () => {
    try {
      setCounts(await getChatUnread());
    } catch {
      /* the badge is non-essential */
    }
  }, []);

  usePolling(refresh, BADGE_POLL_MS, enabled);

  useEffect(() => {
    if (!enabled) return undefined;
    window.addEventListener(CHAT_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(CHAT_CHANGED_EVENT, refresh);
  }, [enabled, refresh]);

  return { counts, refresh };
}
