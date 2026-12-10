import { Building2, MessageSquare } from "lucide-react";

import { formatDateTime } from "../../utils/format";

/** Conversation rows: subject, last message preview, time, unread dot. */
export default function ConversationList({ items, activeId, onSelect, staff = false, emptyText }) {
  if (!items.length) {
    return (
      <div className="cl__empty">
        <MessageSquare size={22} aria-hidden="true" />
        <p>{emptyText || "No conversations yet."}</p>
      </div>
    );
  }
  return (
    <ul className="cl" aria-label="Conversations">
      {items.map((c) => {
        const unread = Number(c.unread) || 0;
        const fromStaff = c.last_message?.from_staff;
        const who = staff
          ? (fromStaff ? "Support" : c.member?.name)
          : (fromStaff ? "HOMLYO Support" : "You");
        return (
          <li key={c.id}>
            <button
              type="button"
              className={`cl__item${c.id === activeId ? " is-active" : ""}${unread ? " is-unread" : ""}`}
              onClick={() => onSelect(c)}
              aria-current={c.id === activeId ? "true" : undefined}
            >
              <span className="cl__top">
                <strong className="cl__subject">{c.subject || "Conversation"}</strong>
                {c.last_message_at && (
                  <time className="cl__time" dateTime={c.last_message_at}>
                    {formatDateTime(c.last_message_at, { withYear: false })}
                  </time>
                )}
              </span>
              {staff && c.member?.name && (
                <span className="cl__member">{c.member.name}</span>
              )}
              {(c.property || c.property_title) && (
                <span className="cl__prop">
                  <Building2 size={12} aria-hidden="true" /> {c.property?.title || c.property_title}
                </span>
              )}
              <span className="cl__preview">
                {who && <b>{who}: </b>}
                {c.last_message?.preview || "No messages yet"}
              </span>
              <span className="cl__meta">
                {c.status === "closed" && <span className="cl__closed">Closed</span>}
                {staff && c.assigned_to && <span className="cl__assignee">{c.assigned_to.name}</span>}
                {unread > 0 && (
                  <span className="cl__unread" aria-label={`${unread} unread`}>{unread}</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
