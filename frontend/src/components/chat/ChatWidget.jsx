import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, MessageCircle, Plus, X } from "lucide-react";

import { useAuth } from "../../auth/AuthContext";
import { OPEN_CHAT_EVENT, listConversations } from "../../api/chatApi";
import useChatUnread from "../../hooks/useChatUnread";
import usePolling from "../../hooks/usePolling";
import { asList } from "../../utils/format";
import { errorMessageFrom } from "../../utils/apiErrors";
import BrandMark from "../ui/BrandMark";
import ChatThread from "./ChatThread";
import ConversationList from "./ConversationList";
import NewConversation from "./NewConversation";
import "./chat.css";

const LIST_POLL_MS = 30000;

/**
 * Floating Live Chat, on every member-facing page: conversations with
 * HOMLYO Support and with listers. Guests get a sign-in prompt; members get
 * their conversations, a thread view (with voice calls) and "new
 * conversation". Other components open it with
 * `openChat({ property: { id, title } })` (ask support about a listing) or
 * `openChat({ property, withLister: true })` (chat with its lister).
 */
export default function ChatWidget({ navigateTo }) {
  const { isAuthenticated, bootstrapped } = useAuth();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState("list"); // list | new | thread
  const [active, setActive] = useState(null);
  const [property, setProperty] = useState(null);
  const [withLister, setWithLister] = useState(false);
  const [list, setList] = useState({ state: "idle", items: [], error: "" });
  const { counts } = useChatUnread(bootstrapped && isAuthenticated);
  const panelRef = useRef(null);
  const launcherRef = useRef(null);

  const loadList = useCallback(async () => {
    try {
      const data = await listConversations({ page_size: 30 });
      const items = asList(data);
      setList({ state: "ready", items, error: "" });
      return items;
    } catch (err) {
      setList((l) => ({ ...l, state: l.items.length ? "ready" : "error", error: errorMessageFrom(err, "Couldn't load your conversations.") }));
      return null;
    }
  }, []);

  usePolling(loadList, LIST_POLL_MS, open && isAuthenticated && view === "list");

  // Open requests from elsewhere ("Ask about this property").
  useEffect(() => {
    const onOpen = async (e) => {
      const prop = e.detail?.property || null;
      const lister = Boolean(e.detail?.withLister);
      setOpen(true);
      if (!isAuthenticated) return;
      if (prop) {
        const items = (await loadList()) || [];
        const kind = lister ? "listing" : "support";
        const existing = items.find((c) => c.property?.id === prop.id && (c.kind || "support") === kind
          && (lister || c.status === "open"));
        if (existing) {
          setActive(existing);
          setView("thread");
          return;
        }
        setProperty(prop);
        setWithLister(lister);
        setView("new");
        return;
      }
      setWithLister(false);
      setView("list");
    };
    window.addEventListener(OPEN_CHAT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, onOpen);
  }, [isAuthenticated, loadList]);

  // Esc closes; focus moves into the panel when it opens.
  useEffect(() => {
    if (!open) return undefined;
    panelRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!bootstrapped) return null;

  const unread = Number(counts?.messages) || 0;
  const back = () => {
    setView("list");
    setActive(null);
    setProperty(null);
    setWithLister(false);
    loadList();
  };

  return (
    <div className="cw">
      {open && (
        <div
          className="cw__panel"
          role="dialog"
          aria-modal="false"
          aria-label="HOMLYO live chat"
          ref={panelRef}
          tabIndex={-1}
        >
          <header className="cw__head">
            {view !== "list" && isAuthenticated ? (
              <button type="button" className="cw__icon" onClick={back} aria-label="Back to conversations">
                <ArrowLeft size={18} />
              </button>
            ) : (
              <span className="cw__mark"><BrandMark /></span>
            )}
            <div className="cw__title">
              <strong>{active?.kind === "listing" ? active.peer?.name || "Live chat" : withLister ? "Message the lister" : "HOMLYO live chat"}</strong>
              <span>
                {active?.kind === "listing" || withLister
                  ? "Chat and voice call, numbers stay private"
                  : active?.property || property
                    ? "HOMLYO support team, not the lister"
                    : "Chat or call our team"}
              </span>
            </div>
            <button type="button" className="cw__icon" onClick={() => setOpen(false)} aria-label="Close chat">
              <X size={18} />
            </button>
          </header>

          <div className="cw__body">
            {!isAuthenticated && (
              <div className="cw__guest">
                <p className="cw__guest-title">Sign in to chat with HOMLYO</p>
                <p>
                  Live chat is for HOMLYO members so we can answer about your listings,
                  verification and protection safely.
                </p>
                <div className="cw__guest-actions">
                  <button type="button" className="ct__send" onClick={() => { setOpen(false); navigateTo("login"); }}>
                    Sign in
                  </button>
                  <button type="button" className="nc__cancel" onClick={() => { setOpen(false); navigateTo("register"); }}>
                    Create an account
                  </button>
                </div>
              </div>
            )}

            {isAuthenticated && view === "list" && (
              <>
                <div className="cw__listbar">
                  <span>Your conversations</span>
                  <button type="button" className="cw__new" onClick={() => { setProperty(null); setWithLister(false); setView("new"); }}>
                    <Plus size={15} aria-hidden="true" /> New
                  </button>
                </div>
                {list.state === "error" && <p className="ct__state ct__state--error" role="alert">{list.error}</p>}
                {list.state !== "error" && list.state !== "ready" && <p className="ct__state">Loading…</p>}
                {list.state === "ready" && (
                  <ConversationList
                    items={list.items}
                    onSelect={(c) => { setActive(c); setView("thread"); }}
                    emptyText="No conversations yet. Ask us anything about buying, renting, listing, verification or protection."
                  />
                )}
                <button type="button" className="cw__all" onClick={() => { setOpen(false); navigateTo("messages"); }}>
                  Open all messages
                </button>
              </>
            )}

            {isAuthenticated && view === "new" && (
              <NewConversation
                property={property}
                withLister={withLister}
                onCancel={back}
                onCreated={(c) => { setActive(c); setProperty(null); setWithLister(false); setView("thread"); }}
              />
            )}

            {isAuthenticated && view === "thread" && active && (
              <ChatThread conversation={active} onUpdated={setActive} compact />
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        ref={launcherRef}
        className={`cw__launcher${open ? " is-open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={open ? "Close HOMLYO live chat" : `Open HOMLYO live chat${unread ? `, ${unread} unread` : ""}`}
      >
        {open ? <X size={22} aria-hidden="true" /> : <MessageCircle size={22} aria-hidden="true" />}
        {!open && <span className="cw__label">Chat with us</span>}
        {!open && unread > 0 && <span className="cw__badge" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
      </button>
    </div>
  );
}
