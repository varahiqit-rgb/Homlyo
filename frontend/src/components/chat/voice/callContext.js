import { createContext, useContext } from "react";

/**
 * Voice calls, app-wide. `null` outside <CallProvider> (signed out), so
 * components simply hide their call buttons.
 *
 *   const calls = useCalls();
 *   calls?.call(conversation)      start a call in a conversation
 *   calls?.busy                    true while any call is in progress
 *   calls?.problem                 why this browser can't call ("" if it can)
 */
export const CallContext = createContext(null);

export const useCalls = () => useContext(CallContext);
