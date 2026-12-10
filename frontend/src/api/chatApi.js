// ============================================================
// HOMLYO-3 - LIVE CHAT API (REST + short polling)
// Backend: /api/chat/conversations/...
// ============================================================

import { apiGet, apiPost } from "./api";

const BASE = "/api/chat/conversations/";

const query = (params = {}) => {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  });
  const s = q.toString();
  return s ? `?${s}` : "";
};

export const listConversations = (params) => apiGet(`${BASE}${query(params)}`);
export const getConversation = (id) => apiGet(`${BASE}${id}/`);
export const startConversation = ({ message, subject, property } = {}) =>
  apiPost(BASE, {
    message,
    ...(subject ? { subject } : {}),
    ...(property ? { property } : {}),
  });
export const getMessages = (id, after) =>
  apiGet(`${BASE}${id}/messages/${after ? `?after=${after}` : ""}`);
export const sendMessage = (id, body) => apiPost(`${BASE}${id}/messages/`, { body });
export const markConversationRead = (id) => apiPost(`${BASE}${id}/read/`, {});
export const closeConversation = (id) => apiPost(`${BASE}${id}/close/`, {});
export const reopenConversation = (id) => apiPost(`${BASE}${id}/reopen/`, {});
export const assignConversation = (id, to) => apiPost(`${BASE}${id}/assign/`, { to });
export const getChatUnread = () => apiGet(`${BASE}unread/`);

export const MESSAGE_MAX_LENGTH = 2000;

// Other parts of the app (property details, dashboard) open the floating
// chat through this event instead of importing the widget.
export const OPEN_CHAT_EVENT = "homlyo:open-chat";
export const openChat = (detail = {}) => {
  try {
    window.dispatchEvent(new CustomEvent(OPEN_CHAT_EVENT, { detail }));
  } catch {
    /* non-browser */
  }
};
// Fired after this tab reads or sends, so badges refresh immediately.
export const CHAT_CHANGED_EVENT = "homlyo:chat-changed";
export const notifyChatChanged = () => {
  try {
    window.dispatchEvent(new CustomEvent(CHAT_CHANGED_EVENT));
  } catch {
    /* non-browser */
  }
};
