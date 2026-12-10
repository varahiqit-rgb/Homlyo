import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, RefreshCw, Search, UserCheck, UserMinus } from "lucide-react";

import { PageHeader } from "../../components/ui/Card";
import { ErrorState, ListSkeleton } from "../../components/ui/States";
import ChatThread from "../../components/chat/ChatThread";
import ConversationList from "../../components/chat/ConversationList";
import "../../components/chat/chat.css";
import {
  CHAT_CHANGED_EVENT,
  assignConversation,
  getConversation,
  listConversations,
} from "../../api/chatApi";
import usePolling from "../../hooks/usePolling";
import { asList } from "../../utils/format";
import { errorMessageFrom } from "../../utils/apiErrors";
import { Alert } from "../components";

const STATUS = [
  { key: "open", label: "Open" },
  { key: "closed", label: "Closed" },
  { key: "", label: "All" },
];
const ASSIGNED = [
  { key: "", label: "Everyone" },
  { key: "me", label: "Mine" },
  { key: "none", label: "Unassigned" },
];

/**
 * SUPPORT CHAT - the HOMLYO team's Live Chat inbox. Lists every member
 * conversation (GET /api/chat/conversations/?scope=all, admin only), shows
 * the member's name and e-mail, and lets an administrator reply, assign to
 * themselves, close or reopen. The first reply assigns it automatically.
 */
export default function AdminSupportChat() {
  const [status, setStatus] = useState("open");
  const [assigned, setAssigned] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [state, setState] = useState({ status: "loading", items: [], count: 0, error: "" });
  const [active, setActive] = useState(null);
  const [assignError, setAssignError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await listConversations({
        scope: "all", status, assigned, q: search, unread: unreadOnly ? 1 : "", page_size: 50,
      });
      const items = asList(data);
      setState({ status: "ready", items, count: data?.count ?? items.length, error: "" });
    } catch (err) {
      setState((s) => ({ ...s, status: s.items.length ? "ready" : "error", error: errorMessageFrom(err, "Couldn't load support conversations.") }));
    }
  }, [status, assigned, search, unreadOnly]);

  usePolling(load, 15000, true, [status, assigned, search, unreadOnly]);

  useEffect(() => {
    window.addEventListener(CHAT_CHANGED_EVENT, load);
    return () => window.removeEventListener(CHAT_CHANGED_EVENT, load);
  }, [load]);

  const select = async (c) => {
    setAssignError("");
    setActive(c);
    try {
      setActive(await getConversation(c.id));
    } catch {
      /* the list row is enough to show the thread */
    }
  };

  const assign = async (to) => {
    setAssignError("");
    try {
      const next = await assignConversation(active.id, to);
      setActive(next);
      load();
    } catch (err) {
      setAssignError(errorMessageFrom(err, "Couldn't change the assignment."));
    }
  };

  const ownSide = active?.side === "member";

  return (
    <>
      <PageHeader
        title="Support chat"
        subtitle="Live chat from members. Replies appear in their widget and Messages page within a few seconds."
        actions={
          <button type="button" className="hm-btn hm-btn--ghost" onClick={load}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        }
      />

      <div className={`msg adm-chat${active ? " has-detail" : ""}`}>
        <aside className="msg__side">
          <div className="msg__tools">
            <div className="msg__tabs" role="tablist" aria-label="Status">
              {STATUS.map((f) => (
                <button key={f.key || "all"} type="button" role="tab" aria-selected={status === f.key}
                  className={status === f.key ? "is-active" : ""} onClick={() => setStatus(f.key)}>
                  {f.label}
                </button>
              ))}
            </div>
            <div className="msg__tabs" role="tablist" aria-label="Assigned to">
              {ASSIGNED.map((f) => (
                <button key={f.key || "all"} type="button" role="tab" aria-selected={assigned === f.key}
                  className={assigned === f.key ? "is-active" : ""} onClick={() => setAssigned(f.key)}>
                  {f.label}
                </button>
              ))}
            </div>
            <label className="adm-chat__check">
              <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
              Waiting for a reply only
            </label>
            <form className="msg__search" role="search" onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }}>
              <Search size={15} aria-hidden="true" />
              <label className="hm-sr-only" htmlFor="adm-chat-q">Search conversations</label>
              <input id="adm-chat-q" value={q} onChange={(e) => setQ(e.target.value)}
                placeholder="Member, e-mail, subject or message" />
            </form>
          </div>
          {state.status === "loading" && <ListSkeleton rows={5} />}
          {state.status === "error" && <ErrorState message={state.error} onRetry={load} />}
          {state.status === "ready" && (
            <ConversationList
              items={state.items}
              activeId={active?.id}
              onSelect={select}
              staff
              emptyText="No conversations match these filters."
            />
          )}
        </aside>

        <section className="msg__main">
          {active && (
            <button type="button" className="msg__back" onClick={() => setActive(null)}>
              <ArrowLeft size={16} aria-hidden="true" /> All conversations
            </button>
          )}
          {active && !ownSide && (
            <div className="adm-chat__assign">
              <span>
                {active.assigned_to ? <>Assigned to <strong>{active.assigned_to.name}</strong></> : "Not assigned yet"}
              </span>
              <button type="button" className="ct__toggle" onClick={() => assign("me")}>
                <UserCheck size={14} aria-hidden="true" /> Assign to me
              </button>
              {active.assigned_to && (
                <button type="button" className="ct__toggle" onClick={() => assign(null)}>
                  <UserMinus size={14} aria-hidden="true" /> Unassign
                </button>
              )}
            </div>
          )}
          {assignError && <Alert>{assignError}</Alert>}
          {active ? (
            <ChatThread
              key={active.id}
              conversation={active}
              staff={!ownSide}
              onUpdated={(c) => { setActive((cur) => ({ ...cur, ...c })); load(); }}
            />
          ) : (
            <div className="msg__placeholder">
              <p>Select a conversation to read and reply.</p>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
