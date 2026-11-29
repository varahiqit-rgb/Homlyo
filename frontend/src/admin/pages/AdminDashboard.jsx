import {
  BadgeCheck,
  Building2,
  CreditCard,
  Inbox,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";

import Card, { CardLink, PageHeader, StatCard } from "../../components/ui/Card";
import Badge from "../../components/ui/Badge";
import StatusBadge from "../../components/ui/StatusBadge";
import { ErrorState, StatSkeleton, ListSkeleton } from "../../components/ui/States";
import { errorMessageFrom } from "../../utils/apiErrors";
import { getOverview } from "../adminApi";
import { AdminTable, Bars } from "../components";
import { dateTime, humanize, money, moneyMap, ROLE_LABELS } from "../format";
import useAdminQuery from "../useAdminQuery";

export default function AdminDashboard({ navigateTo }) {
  const query = useAdminQuery(getOverview, "overview");
  const d = query.data;

  return (
    <>
      <PageHeader
        title="Admin overview"
        subtitle="Platform health across users, listings, verification, payments and enquiries."
        actions={
          <button className="hm-btn hm-btn--ghost" onClick={query.reload}>
            <RefreshCw size={15} /> Refresh
          </button>
        }
      />

      {query.status === "error" && (
        <ErrorState message={errorMessageFrom(query.error)} onRetry={query.reload} />
      )}

      {!d && query.status === "loading" && (
        <>
          <StatSkeleton count={4} />
          <div style={{ marginTop: 24 }}>
            <ListSkeleton rows={5} />
          </div>
        </>
      )}

      {d && (
        <>
          <div className="ap-grid ap-grid--stats">
            <StatCard icon={Users} value={d.users.total} label={`Users · ${d.users.new_7d} new this week`} />
            <StatCard
              icon={Building2}
              tone="green"
              value={d.properties.total}
              label={`Properties · ${d.properties.new_30d} new in 30 days`}
            />
            <StatCard
              icon={BadgeCheck}
              tone="amber"
              value={d.properties.awaiting_review}
              label="Awaiting verification"
            />
            <StatCard
              icon={CreditCard}
              tone="violet"
              value={moneyMap(d.payments.captured_30d_amount)}
              label={`Captured in 30 days · ${d.payments.captured_30d_count} payments`}
            />
            <StatCard icon={Inbox} tone="blue" value={d.enquiries.new} label="New enquiries" />
            <StatCard
              icon={ShieldCheck}
              tone="green"
              value={d.protection.active_orders}
              label={`Active protection · ${d.protection.open_assessments} open assessments`}
            />
            <StatCard
              icon={UserPlus}
              tone="amber"
              value={d.users.unverified}
              label="Accounts not yet verified"
            />
            <StatCard
              icon={CreditCard}
              tone="amber"
              value={d.payments.failed_30d}
              label={`Failed payments (30 days) · ${d.payments.refunds_open} open refunds`}
            />
          </div>

          <div className="ap-grid ap-grid--2" style={{ marginTop: 24 }}>
            <Card title="Users by role" action={<CardLink onClick={() => navigateTo("admin/users")}>Manage users</CardLink>}>
              <Bars
                rows={Object.entries(d.users.by_role).map(([role, count]) => ({
                  label: ROLE_LABELS[role] || humanize(role),
                  count,
                }))}
              />
            </Card>
            <Card
              title="Properties by verification state"
              action={<CardLink onClick={() => navigateTo("admin/verifications")}>Review queue</CardLink>}
            >
              <Bars
                rows={Object.entries(d.properties.by_verification).map(([state, count]) => ({
                  label: humanize(state),
                  count,
                }))}
              />
            </Card>
          </div>

          <div className="ap-grid ap-grid--2" style={{ marginTop: 24 }}>
            <Card title="Newest users" action={<CardLink onClick={() => navigateTo("admin/users")}>View all</CardLink>}>
              <AdminTable
                caption="Newest users"
                rows={d.recent.users}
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
                  { key: "role", label: "Role", render: (u) => ROLE_LABELS[u.role] || u.role },
                  { key: "date_joined", label: "Joined", render: (u) => dateTime(u.date_joined), hideSm: true },
                ]}
              />
            </Card>
            <Card
              title="Newest listings"
              action={<CardLink onClick={() => navigateTo("admin/properties")}>View all</CardLink>}
            >
              <AdminTable
                caption="Newest listings"
                rows={d.recent.properties}
                columns={[
                  {
                    key: "title",
                    label: "Property",
                    render: (p) => (
                      <>
                        <span className="adm-cell-main">{p.title}</span>
                        <span className="adm-cell-sub">{p.city}</span>
                      </>
                    ),
                  },
                  { key: "verification_status", label: "Verification", render: (p) => <StatusBadge status={p.verification_status} /> },
                ]}
              />
            </Card>
          </div>

          <div className="ap-grid ap-grid--2" style={{ marginTop: 24 }}>
            <Card
              title="Latest payments"
              action={<CardLink onClick={() => navigateTo("admin/payments")}>View all</CardLink>}
            >
              <AdminTable
                caption="Latest payments"
                rows={d.recent.payments}
                columns={[
                  {
                    key: "reference",
                    label: "Reference",
                    render: (t) => (
                      <>
                        <span className="adm-cell-main adm-mono">{t.reference}</span>
                        <span className="adm-cell-sub">{t.user?.email}</span>
                      </>
                    ),
                  },
                  { key: "amount", label: "Amount", className: "adm-num", render: (t) => money(t.amount, t.currency) },
                  { key: "status", label: "Status", render: (t) => <Badge status={t.status} /> },
                ]}
              />
            </Card>
            <Card
              title="Latest enquiries"
              action={<CardLink onClick={() => navigateTo("admin/enquiries")}>View all</CardLink>}
            >
              <AdminTable
                caption="Latest enquiries"
                rows={d.recent.enquiries}
                columns={[
                  {
                    key: "full_name",
                    label: "From",
                    render: (e) => (
                      <>
                        <span className="adm-cell-main">{e.full_name}</span>
                        <span className="adm-cell-sub">{e.interest}</span>
                      </>
                    ),
                  },
                  { key: "status", label: "Status", render: (e) => <Badge status={e.status} /> },
                  { key: "created_at", label: "Received", render: (e) => dateTime(e.created_at), hideSm: true },
                ]}
              />
            </Card>
          </div>
        </>
      )}
    </>
  );
}
