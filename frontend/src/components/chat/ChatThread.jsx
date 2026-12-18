import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Ban, Building2, Lock, Phone, PhoneMissed, RotateCcw, Send, XCircle } from "lucide-react";

import {
  MESSAGE_MAX_LENGTH,
  blockConversation,
  closeConversation,
  getMessages,
  markConversationRead,
  notifyChatChanged,
  reopenConversation,
  sendMessage,
  unblockConversation,
} from "../../api/chatApi";
import usePolling from "../../hooks/usePolling";
import { errorMessageFrom } from "../../utils/apiErrors";
import { formatDate, formatDateTime } from "../../utils/format";
import { useCalls } from "./voice/callContext";
import "./voice/voice.css";

export const THREAD_POLL_MS = 2500;

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const timeOf = (v) =>
  new Date(v).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/**
 * One conversation: messages (oldest first), polling for new ones every
 * 2.5 s while visible, a composer, close / reopen, a voice call button,
 * and block / unblock for chats with a lister.
 *
 * Message bodies are rendered as React text nodes only - never as HTML.
 * Used by the floating widget, the dashboard Messages page and the admin
 * Support inbox (`staff` changes labels only; the server decides sides).
 */
export default function ChatThread({ conversation, onUpdated, staff = false, compact = false }) {
  const id = conversation?.id;
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState(conversation?.status || "open");
  const [load, setLoad] = useState({ state: "loading", error: "" });
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState({ on: Boolean(conversation?.blocked), mine: Boolean(conversation?.blocked_by_me) });
  const calls = useCalls();
  const lastId = useRef(0);
  const listRef = useRef(null);
  const stick = useRef(true);

  const merge = useCallback((incoming) => {
    if (!incoming?.length) return false;
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const add = incoming.filter((m) => !seen.has(m.id));
      return add.length ? [...prev, ...add] : prev;
    });
    lastId.current = Math.max(lastId.current, ...incoming.map((m) => m.id));
    return true;
  }, []);

  const markRead = useCallback(async () => {
    try {
      await markConversationRead(id);
      notifyChatChanged();
    } catch {
      /* non-essential */
    }
  }, [id]);

  // Initial load whenever the conversation changes.
  useEffect(() => {
    let cancelled = false;
    setMessages([]);
    lastId.current = 0;
    stick.current = true;
    setLoad({ state: "loading", error: "" });
    setStatus(conversation?.status || "open");
    setDraft("");
    setSendError("");
    setBlocked({ on: Boolean(conversation?.blocked), mine: Boolean(conversation?.blocked_by_me) });
    if (!id) return undefined;
    getMessages(id)
      .then((data) => {
        if (cancelled) return;
        merge(data?.results || []);
        if (data?.status) setStatus(data.status);
        setLoad({ state: "ready", error: "" });
        markRead();
      })
      .catch((err) => {
        if (!cancelled) setLoad({ state: "error", error: errorMessageFrom(err, "Couldn't load this conversation.") });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const poll = useCallback(async () => {
    // after=0 also covers a thread that had no messages yet (e.g. only a
    // call): the first message from the other side still arrives.
    if (!id) return;
    const data = await getMessages(id, lastId.current);
    if (data?.status) setStatus(data.status);
    const fresh = (data?.results || []).filter((m) => !m.mine);
    if (merge(data?.results || []) && fresh.length) markRead();
  }, [id, merge, markRead]);

  usePolling(poll, THREAD_POLL_MS, load.state === "ready", [id]);

  // Keep the view pinned to the newest message unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };

  const submit = async (e) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || sending || status === "closed") return;
    if (body.length > MESSAGE_MAX_LENGTH) {
      setSendError(`Messages can be at most ${MESSAGE_MAX_LENGTH} characters.`);
      return;
    }
    setSending(true);
    setSendError("");
    try {
      const msg = await sendMessage(id, body);
      stick.current = true;
      merge([msg]);
      setDraft("");
      notifyChatChanged();
      onUpdated?.({ ...conversation, status, last_message: { preview: body, from_staff: staff || conversation.side === "lister", created_at: msg.created_at } });
    } catch (err) {
      setSendError(errorMessageFrom(err, "Your message wasn't sent. Please try again."));
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  };

  const toggle = async () => {
    setBusy(true);
    setSendError("");
    try {
      const next = status === "closed" ? await reopenConversation(id) : await closeConversation(id);
      setStatus(next.status);
      onUpdated?.(next);
      notifyChatChanged();
    } catch (err) {
      setSendError(errorMessageFrom(err, "Couldn't update this conversation."));
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = async () => {
    setBusy(true);
    setSendError("");
    try {
      const next = blocked.on ? await unblockConversation(id) : await blockConversation(id);
      setBlocked({ on: Boolean(next.blocked), mine: Boolean(next.blocked_by_me) });
      onUpdated?.(next);
      notifyChatChanged();
    } catch (err) {
      setSendError(errorMessageFrom(err, "Couldn't update this chat."));
    } finally {
      setBusy(false);
    }
  };

  if (!id) return null;
  const property = conversation.property;
  const listing = conversation.kind === "listing";
  const peer = conversation.peer;
  const canCall = Boolean(calls) && status !== "closed" && !blocked.on;
  const remaining = MESSAGE_MAX_LENGTH - draft.length;

  return (
    <section className={`ct${compact ? " ct--compact" : ""}`} aria-label={`Conversation: ${conversation.subject}`}>
      <header className="ct__head">
        <div className="ct__title">
          <strong>{conversation.subject || "Conversation"}</strong>
          {(property || conversation.property_title) && (
            <span className="ct__prop">
              <Building2 size={13} aria-hidden="true" />
              {property ? property.title : `${conversation.property_title} (removed)`}
            </span>
          )}
          {!staff && listing && peer?.name && (
            <span className="ct__peer">
              Chat with {peer.name}{peer.role === "lister" ? " (lister)" : peer.role === "enquirer" ? " (interested in your listing)" : ""}
            </span>
          )}
          {staff && conversation.member && (
            <span className="ct__member">
              {conversation.member.name}
              {conversation.member.email ? ` · ${conversation.member.email}` : ""}
            </span>
          )}
        </div>
        <div className="ct__tools">
          {calls && (
            <button
              type="button"
              className="ct__call"
              onClick={() => calls.call({ ...conversation, peer: peer || conversation.peer })}
              disabled={!canCall || calls.busy || Boolean(calls.problem)}
              title={calls.problem || (blocked.on ? "This chat is blocked" : status === "closed" ? "Reopen to call"
                : listing
                  ? "Voice call in HOMLYO: rings the other person while they have HOMLYO open"
                  : staff
                    ? "Voice call in HOMLYO: rings the member while they have HOMLYO open"
                    : "Voice call in HOMLYO: rings the support team members who are online")}
            >
              <Phone size={14} aria-hidden="true" /> Call
            </button>
          )}
          {listing && (!blocked.on || blocked.mine) && (
            <button type="button" className="ct__toggle" onClick={toggleBlock} disabled={busy}>
              <Ban size={14} aria-hidden="true" /> {blocked.on ? "Unblock" : "Block"}
            </button>
          )}
          <button type="button" className="ct__toggle" onClick={toggle} disabled={busy}>
            {status === "closed" ? <RotateCcw size={14} aria-hidden="true" /> : <XCircle size={14} aria-hidden="true" />}
            {status === "closed" ? "Reopen" : "Close"}
          </button>
        </div>
      </header>

      <div className="ct__list" ref={listRef} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions">
        {load.state === "loading" && <p className="ct__state">Loading messages…</p>}
        {load.state === "error" && <p className="ct__state ct__state--error" role="alert">{load.error}</p>}
        {load.state === "ready" && messages.length === 0 && (
          <p className="ct__state">No messages yet.</p>
        )}
        {messages.map((m, i) => {
          const showDay = i === 0 || !sameDay(messages[i - 1].created_at, m.created_at);
          if (m.kind === "call") {
            const missed = !m.body.startsWith("Voice call");
            return (
              <div key={m.id} className="ct__row">
                {showDay && <p className="ct__day">{formatDate(m.created_at)}</p>}
                <p className={`ct__calllog${missed ? " is-missed" : ""}`}>
                  {missed ? <PhoneMissed size={13} aria-hidden="true" /> : <Phone size={13} aria-hidden="true" />}
                  {m.body} · <time dateTime={m.created_at}>{timeOf(m.created_at)}</time>
                </p>
              </div>
            );
          }
          return (
            <div key={m.id} className="ct__row">
              {showDay && <p className="ct__day">{formatDate(m.created_at)}</p>}
              <div className={`ct__msg${m.mine ? " ct__msg--mine" : ""}${m.from_staff ? " ct__msg--staff" : ""}`}>
                {!m.mine && <span className="ct__who">{m.sender_name}</span>}
                <p className="ct__body">{m.body}</p>
                <time className="ct__time" dateTime={m.created_at} title={formatDateTime(m.created_at)}>
                  {timeOf(m.created_at)}
                </time>
              </div>
            </div>
          );
        })}
      </div>

      {blocked.on ? (
        <p className="ct__blocked">
          <Ban size={14} aria-hidden="true" />
          {blocked.mine
            ? "You blocked this chat. Unblock it to send messages or call."
            : "This chat has been blocked. You can't send messages or call."}
        </p>
      ) : status === "closed" ? (
        <p className="ct__closed">
          <Lock size={14} aria-hidden="true" /> This conversation is closed. Reopen it to send a message.
        </p>
      ) : (
        <form className="ct__composer" onSubmit={submit}>
          <label className="hm-sr-only" htmlFor={`ct-input-${id}`}>Message</label>
          <textarea
            id={`ct-input-${id}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            rows={compact ? 2 : 3}
            maxLength={MESSAGE_MAX_LENGTH}
            placeholder={staff ? "Reply to the member…" : listing && peer?.name ? `Message ${peer.name}…` : "Write a message…"}
            disabled={load.state !== "ready"}
          />
          <div className="ct__bar">
            <span className={`ct__count${remaining < 100 ? " is-low" : ""}`} aria-live="polite">
              {remaining < 200 ? `${remaining} left` : "Enter to send · Shift+Enter for a new line"}
            </span>
            <button type="submit" className="ct__send" disabled={sending || !draft.trim() || load.state !== "ready"}>
              <Send size={15} aria-hidden="true" /> {sending ? "Sending…" : "Send"}
            </button>
          </div>
        </form>
      )}
      {sendError && <p className="ct__error" role="alert">{sendError}</p>}
    </section>
  );
}
