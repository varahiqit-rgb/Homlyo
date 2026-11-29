import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bell,
  CheckCheck,
  RefreshCw,
  ShieldCheck,
  IndianRupee,
  Building2,
  ClipboardCheck,
  Info,
} from "lucide-react";

import "./Notifications.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader } from "../../ui/Card";
import { ListSkeleton, EmptyState, ErrorState } from "../../ui/States";

import {
  getNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from "../../../api/notificationApi";
import { asList, formatDateTime } from "../../../utils/format";

const isRead = (n) => Boolean(n.is_read ?? n.read);
const fmt = (v) => (v ? formatDateTime(v, { withYear: false }) : "");

const ICON = {
  security: ShieldCheck,
  payment: IndianRupee,
  order: IndianRupee,
  property: Building2,
  inspection: ClipboardCheck,
  system: Info,
};

/**
 * Notifications — GET /api/dashboard/notifications/ (scoped to the user).
 * Mark-as-read is optimistic; the server call reconciles on the next load.
 * There is no delete endpoint, so dismissal is local only.
 */
function Notifications({ navigateTo }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all"); // all | unread

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      setItems(asList(await getNotifications()));
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load notifications.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(
    () => (filter === "unread" ? items.filter((n) => !isRead(n)) : items),
    [items, filter]
  );
  const unreadCount = items.filter((n) => !isRead(n)).length;

  const readOne = async (n) => {
    if (isRead(n)) return;
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true, read: true } : x)));
    try {
      await markNotificationAsRead(n.id);
    } catch {
      /* optimistic; refresh reconciles */
    }
  };

  const readAll = async () => {
    setItems((prev) => prev.map((x) => ({ ...x, is_read: true, read: true })));
    try {
      await markAllNotificationsAsRead();
    } catch {
      /* optimistic */
    }
  };

  return (
    <AppShell active="notifications" navigateTo={navigateTo} title="Notifications">
      <PageHeader
        title="Notifications"
        subtitle={unreadCount ? `${unreadCount} unread` : "You're all caught up"}
        actions={
          <>
            <button className="hm-btn hm-btn--ghost" onClick={load}>
              <RefreshCw size={15} /> Refresh
            </button>
            <button className="hm-btn" onClick={readAll} disabled={!unreadCount}>
              <CheckCheck size={16} /> Mark all read
            </button>
          </>
        }
      />

      <Card>
        <div className="nf-tabs">
          <button className={filter === "all" ? "is-active" : ""} onClick={() => setFilter("all")}>
            All
          </button>
          <button className={filter === "unread" ? "is-active" : ""} onClick={() => setFilter("unread")}>
            Unread {unreadCount ? `(${unreadCount})` : ""}
          </button>
        </div>

        <div style={{ marginTop: 12 }}>
          {status === "loading" ? (
            <ListSkeleton rows={6} />
          ) : status === "error" ? (
            <ErrorState message={error} onRetry={load} />
          ) : shown.length === 0 ? (
            <EmptyState
              icon={Bell}
              title={filter === "unread" ? "No unread notifications" : "Nothing here yet"}
              message="Security, order and payment updates will appear here."
            />
          ) : (
            <div className="ap-list">
              {shown.map((n) => {
                const Icon = ICON[n.notification_type] || Bell;
                return (
                  <button
                    key={n.id}
                    className={`nf-row${isRead(n) ? "" : " is-unread"}`}
                    onClick={() => readOne(n)}
                  >
                    <span className="ap-listrow__icon">
                      <Icon size={16} />
                    </span>
                    <div className="ap-listrow__body">
                      <strong>{n.title}</strong>
                      <span>{n.message}</span>
                    </div>
                    <time>{fmt(n.created_at)}</time>
                    {!isRead(n) && <span className="nf-dot" aria-label="Unread" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Card>
    </AppShell>
  );
}

export default Notifications;
