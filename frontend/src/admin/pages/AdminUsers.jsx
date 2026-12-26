import { useCallback, useState } from "react";
import { RefreshCw, Search } from "lucide-react";

import Card, { PageHeader } from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import StatusBadge from "../../components/ui/StatusBadge";
import { ListSkeleton, ErrorState } from "../../components/ui/States";
import { useAuth } from "../../auth/AuthContext";
import { errorMessageFrom } from "../../utils/apiErrors";
import { getUser, listUsers, updateUser } from "../adminApi";
import { AdminTable, Alert, Check, Drawer, KeyValues, ListBody, Pagination } from "../components";
import { date, dateTime, ROLE_LABELS } from "../format";
import useAdminQuery from "../useAdminQuery";
import { UserWhatsAppFollowup } from "../WhatsAppTemplateSection";

const STAFF_ROLES = ["user", "legal_expert", "security_executive"];
// Older / operator-created accounts may have no verification timestamp.
const verifiedOn = (at) => (at ? `Verified ${date(at)}` : "Verified");

export default function AdminUsers({ me }) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ q: "", role: "", is_active: "", is_verified: "", page: 1 });
  const [selectedId, setSelectedId] = useState(null);

  const query = useAdminQuery(() => listUsers(filters), JSON.stringify(filters));
  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value, page: 1 }));

  return (
    <>
      <PageHeader
        title="User management"
        subtitle="Search accounts, review verification and manage roles and access."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={query.reload}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />
      <Card>
        <form
          className="adm-toolbar"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter("q", search.trim());
          }}
        >
          <input
            className="hm-input adm-search"
            type="search"
            placeholder="Search name, e-mail or phone"
            aria-label="Search users"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="hm-select" aria-label="Role" value={filters.role} onChange={(e) => setFilter("role", e.target.value)}>
            <option value="">All roles</option>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <select className="hm-select" aria-label="Status" value={filters.is_active} onChange={(e) => setFilter("is_active", e.target.value)}>
            <option value="">Any status</option>
            <option value="true">Active</option>
            <option value="false">Deactivated</option>
          </select>
          <select className="hm-select" aria-label="Verification" value={filters.is_verified} onChange={(e) => setFilter("is_verified", e.target.value)}>
            <option value="">Any verification</option>
            <option value="true">Verified</option>
            <option value="false">Not verified</option>
          </select>
          <button className="hm-btn" type="submit">
            <Search size={15} /> Search
          </button>
        </form>

        <ListBody query={query} empty={{ title: "No users match these filters" }}>
          {(rows) => (
            <>
              <AdminTable
                caption="Users"
                rows={rows}
                onRowClick={(u) => setSelectedId(u.id)}
                columns={[
                  {
                    key: "name",
                    label: "User",
                    render: (u) => (
                      <>
                        <span className="adm-cell-main">{u.name || "—"}</span>
                        <span className="adm-cell-sub">{u.email}</span>
                      </>
                    ),
                  },
                  { key: "mobile", label: "Phone", hideSm: true, render: (u) => <span className="adm-mono">{u.mobile || "—"}</span> },
                  {
                    key: "role",
                    label: "Role",
                    render: (u) => (
                      <Badge status={u.is_superuser ? "superuser" : u.role === "admin" ? "admin" : "neutral"}>
                        {u.is_superuser ? "Superuser" : ROLE_LABELS[u.role] || u.role}
                      </Badge>
                    ),
                  },
                  { key: "is_verified", label: "Verified", render: (u) => <Check ok={u.is_verified} /> },
                  {
                    key: "is_active",
                    label: "Status",
                    render: (u) => <Badge status={u.is_active ? "active" : "inactive"}>{u.is_active ? "Active" : "Deactivated"}</Badge>,
                  },
                  { key: "property_count", label: "Listings", className: "adm-num", hideSm: true },
                  { key: "date_joined", label: "Joined", hideSm: true, render: (u) => date(u.date_joined) },
                ]}
              />
              <Pagination page={filters.page} count={query.data?.count} onChange={(page) => setFilters((f) => ({ ...f, page }))} />
            </>
          )}
        </ListBody>
      </Card>

      {selectedId && (
        <UserDrawer
          id={selectedId}
          me={me}
          onClose={() => setSelectedId(null)}
          onChanged={query.reload}
        />
      )}
    </>
  );
}

function UserDrawer({ id, me, onClose, onChanged }) {
  const { user: current } = useAuth();
  const detail = useAdminQuery(() => getUser(id), `user-${id}`);
  const [role, setRole] = useState(null);
  const [confirm, setConfirm] = useState(null); // { body, title, message, destructive }
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ tone: "", text: "" });

  const u = detail.data;
  const isSelf = u && current && u.id === current.id;
  const isSuper = Boolean(me?.is_superuser);
  const targetIsAdminLevel = u && (u.role === "admin" || u.is_superuser);
  // Mirrors the server rules for the UI only; the API enforces them.
  const canEditRole = u && !isSelf && (isSuper || (!targetIsAdminLevel));
  const canToggleActive = u && !isSelf && (isSuper || !targetIsAdminLevel);
  const roleOptions = isSuper ? [...STAFF_ROLES, "admin"] : STAFF_ROLES;
  const selectedRole = role ?? u?.role;

  const apply = useCallback(async () => {
    if (!confirm) return;
    setBusy(true);
    setMessage({ tone: "", text: "" });
    try {
      await updateUser(id, confirm.body);
      setMessage({ tone: "success", text: "Saved. The change is in the audit log." });
      setRole(null);
      detail.reload();
      onChanged();
    } catch (err) {
      setMessage({ tone: "error", text: errorMessageFrom(err, "This change was not allowed.") });
      // The account may have changed elsewhere; show its current state.
      setRole(null);
      detail.reload();
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }, [confirm, id, detail, onChanged]);

  return (
    <Drawer open title={u?.name || u?.email || "User"} subtitle={u?.email} onClose={onClose}>
      {detail.status === "loading" && !u && <ListSkeleton rows={4} />}
      {detail.status === "error" && <ErrorState message={errorMessageFrom(detail.error)} onRetry={detail.reload} />}
      {u && (
        <>
          <Alert tone={message.tone || "info"}>{message.text}</Alert>
          <section>
            <h3 className="adm-section-title">Account</h3>
            <KeyValues
              items={[
                ["Name", u.name || "—"],
                ["E-mail", u.email],
                ["Phone", <span key="m" className="adm-mono">{u.mobile || "—"}</span>],
                ["Country", u.phone_country || "—"],
                ["Role", u.is_superuser ? "Superuser" : ROLE_LABELS[u.role]],
                ["Status", u.is_active ? "Active" : "Deactivated"],
                ["Joined", dateTime(u.date_joined)],
                ["Last sign-in", dateTime(u.last_login)],
              ]}
            />
          </section>
          <section>
            <h3 className="adm-section-title">Verification</h3>
            <KeyValues
              items={[
                ["Account verified", <Check key="a" ok={u.is_verified} />],
                ["E-mail OTP", <Check key="e" ok={u.email_verified} yes={verifiedOn(u.email_verified_at)} />],
                ["Phone OTP", <Check key="p" ok={u.phone_verified} yes={verifiedOn(u.phone_verified_at)} />],
              ]}
            />
            <p className="adm-note">
              OTP proofs can only be completed by the account owner. Admins cannot mark them as verified.
            </p>
          </section>
          <section>
            <h3 className="adm-section-title">Activity</h3>
            <KeyValues
              items={[
                ["Listings", u.stats.properties],
                ["Protection orders", u.stats.protection_orders],
                ["Captured payments", u.stats.payments_captured],
                ["Membership", u.stats.membership || "None"],
                ["Failed sign-ins (24h)", u.stats.failed_logins_24h],
              ]}
            />
            {u.recent_properties.length > 0 && (
              <ul className="ap-list" style={{ marginTop: 12 }}>
                {u.recent_properties.map((p) => (
                  <li key={p.id} className="ap-listrow">
                    <div className="ap-listrow__body">
                      <strong>{p.title}</strong>
                      <small>{p.city} · {date(p.created_at)}</small>
                    </div>
                    <StatusBadge status={p.verification_status} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <UserWhatsAppFollowup user={u} />

          <section>
            <h3 className="adm-section-title">Role and access</h3>
            {isSelf && <p className="adm-note">You cannot change your own role or deactivate your own account.</p>}
            {!isSelf && targetIsAdminLevel && !isSuper && (
              <p className="adm-note">Only a superuser can change or deactivate an administrator.</p>
            )}
            <div className="adm-actions" style={{ alignItems: "center" }}>
              <select
                className="hm-select"
                aria-label="Role"
                style={{ width: "auto" }}
                value={selectedRole}
                disabled={!canEditRole || u.is_superuser || busy}
                onChange={(e) => setRole(e.target.value)}
              >
                {[...new Set([...roleOptions, u.role])].map((r) => (
                  <option key={r} value={r} disabled={!roleOptions.includes(r)}>
                    {ROLE_LABELS[r] || r}
                  </option>
                ))}
              </select>
              <button
                className="hm-btn"
                disabled={!canEditRole || busy || selectedRole === u.role}
                onClick={() =>
                  setConfirm({
                    body: { role: selectedRole },
                    title: "Change role?",
                    message: `${u.email} will become ${ROLE_LABELS[selectedRole]}. This takes effect on their next request.`,
                  })
                }
              >
                Save role
              </button>
              <span className="adm-toolbar__spacer" />
              <button
                className={`hm-btn${u.is_active ? " hm-btn--danger" : " hm-btn--success"}`}
                disabled={!canToggleActive || busy}
                onClick={() =>
                  setConfirm({
                    body: { is_active: !u.is_active },
                    destructive: u.is_active,
                    title: u.is_active ? "Deactivate account?" : "Reactivate account?",
                    message: u.is_active
                      ? "They are signed out everywhere at once and cannot sign in until reactivated."
                      : "They will be able to sign in again.",
                  })
                }
              >
                {u.is_active ? "Deactivate" : "Reactivate"}
              </button>
            </div>
          </section>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title}
        message={confirm?.message}
        destructive={confirm?.destructive}
        confirmLabel="Confirm"
        busy={busy}
        onConfirm={apply}
        onClose={() => !busy && setConfirm(null)}
      />
    </Drawer>
  );
}
