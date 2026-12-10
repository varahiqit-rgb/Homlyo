import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, MessageSquarePlus, RefreshCw, Search } from "lucide-react";

import AppShell from "../../ui/AppShell";
import { PageHeader } from "../../ui/Card";
import { ErrorState, ListSkeleton } from "../../ui/States";
import ChatThread from "../../chat/ChatThread";
import ConversationList from "../../chat/ConversationList";
import NewConversation from "../../chat/NewConversation";
import "../../chat/chat.css";

import { CHAT_CHANGED_EVENT, listConversations } from "../../../api/chatApi";
import usePolling from "../../../hooks/usePolling";
import { asList } from "../../../utils/format";
import { errorMessageFrom } from "../../../utils/apiErrors";

const FILTERS = [
  { key: "", label: "All" },
  { key: "open", label: "Open" },
  { key: "closed", label: "Closed" },
];

/**
 * MESSAGES - the member's Live Chat conversations: with HOMLYO Support, and
 * with listers (as a buyer) or enquirers (as a lister). Voice calls start
 * from the thread header.
 * List on the left, the open thread on the right (one at a time on phones).
 */
export default function Messages({ navigateTo }) {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [state, setState] = useState({ status: "loading", items: [], error: "" });
  const [active, setActive] = useState(null);
  const [composing, setComposing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await listConversations({ status, q: search, page_size: 50 });
      const items = asList(data);
      setState({ status: "ready", items, error: "" });
      setActive((cur) => (cur ? items.find((c) => c.id === cur.id) || cur : cur));
    } catch (err) {
      setState((s) => ({ ...s, status: s.items.length ? "ready" : "error", error: errorMessageFrom(err, "Couldn't load your messages.") }));
    }
  }, [status, search]);

  usePolling(load, 30000, true, [status, search]);

  useEffect(() => {
    window.addEventListener(CHAT_CHANGED_EVENT, load);
    return () => window.removeEventListener(CHAT_CHANGED_EVENT, load);
  }, [load]);

  const select = (c) => {
    setComposing(false);
    setActive(c);
  };

  const showDetail = composing || active;

  return (
    <AppShell active="messages" navigateTo={navigateTo} title="Messages">
      <PageHeader
        title="Messages"
        subtitle="Live chat and voice calls with the HOMLYO support team, and with owners, agents and builders about their listings. Phone numbers stay private."
        actions={
          <button type="button" className="hm-btn" onClick={() => { setActive(null); setComposing(true); }}>
            <MessageSquarePlus size={16} aria-hidden="true" /> New conversation
          </button>
        }
      />

      <div className={`msg${showDetail ? " has-detail" : ""}`}>
        <aside className="msg__side">
          <div className="msg__tools">
            <div className="msg__tabs" role="tablist" aria-label="Filter conversations">
              {FILTERS.map((f) => (
                <button
                  key={f.key || "all"}
                  type="button"
                  role="tab"
                  aria-selected={status === f.key}
                  className={status === f.key ? "is-active" : ""}
                  onClick={() => setStatus(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <form
              className="msg__search"
              role="search"
              onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }}
            >
              <Search size={15} aria-hidden="true" />
              <label className="hm-sr-only" htmlFor="msg-q">Search messages</label>
              <input id="msg-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages" />
              <button type="button" className="cw__icon" onClick={load} aria-label="Refresh">
                <RefreshCw size={15} />
              </button>
            </form>
          </div>
          {state.status === "loading" && <ListSkeleton rows={4} />}
          {state.status === "error" && <ErrorState message={state.error} onRetry={load} />}
          {state.status === "ready" && (
            <ConversationList
              items={state.items}
              activeId={active?.id}
              onSelect={select}
              emptyText={search || status ? "No conversations match." : "No conversations yet. Start one and our team will reply here."}
            />
          )}
        </aside>

        <section className="msg__main">
          {showDetail && (
            <button type="button" className="msg__back" onClick={() => { setActive(null); setComposing(false); }}>
              <ArrowLeft size={16} aria-hidden="true" /> All conversations
            </button>
          )}
          {composing && (
            <div className="msg__new">
              <h2>New conversation</h2>
              <NewConversation
                onCancel={() => setComposing(false)}
                onCreated={(c) => { setComposing(false); setActive(c); load(); }}
              />
            </div>
          )}
          {!composing && active && (
            <ChatThread
              key={active.id}
              conversation={active}
              onUpdated={(c) => { setActive((cur) => ({ ...cur, ...c })); load(); }}
            />
          )}
          {!composing && !active && (
            <div className="msg__placeholder">
              <p>Select a conversation, or start a new one.</p>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
