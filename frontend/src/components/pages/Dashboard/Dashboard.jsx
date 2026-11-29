import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  ShieldCheck,
  ShieldHalf,
  BadgeCheck,
  ShoppingBag,
  ArrowRight,
  ClipboardCheck,
  Bell,
  CheckCircle2,
  Clock3,
  XCircle,
  Plus,
  IndianRupee,
  Crown,
} from "lucide-react";

import "./Dashboard.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader, StatCard, CardLink } from "../../ui/Card";
import Badge from "../../ui/Badge";
import VerificationTimeline from "../../ui/VerificationTimeline";
import { StatSkeleton, ListSkeleton, EmptyState, ErrorState } from "../../ui/States";
import AdminAssessmentQueue from "./AdminAssessmentQueue";

import { useAuth } from "../../../auth/AuthContext";
import { canManageAssessments } from "../../../utils/auth";
import { getDashboardSummary } from "../../../api/dashboardApi";
import { getProperties } from "../../../api/propertyApi";
import { getMyOrders } from "../../../api/orderApi";
import { getNotifications } from "../../../api/notificationApi";
import { getMyVisits } from "../../../api/visitApi";
import { SERVICE_NAMES, FREE_LISTING_LIMIT } from "../../../constants/serviceNames";
import { asList, formatDate, formatINR, mediaUrl } from "../../../utils/format";
import AppointmentTime from "../../ui/AppointmentTime";
import PropertyImage from "../../ui/PropertyImage";

const inr = formatINR;

const fmtDate = (v) => formatDate(v);
const pad2 = (n) => String(n ?? 0).padStart(2, "0");

/**
 * Dashboard — a real SaaS overview built entirely from the Django APIs.
 *
 * The page is organised around the three product modules, which are
 * deliberately kept separate here:
 *   1. PROPERTIES      — listing / discovery counts
 *   2. VERIFICATION    — document review pipeline + latest timeline
 *   3. SECURE PROPERTY  — protection service (assessment → plan → payment)
 *
 * `/api/dashboard/summary/` returns all three blocks pre-computed and
 * scoped to the user; recent-activity lists are fetched alongside it.
 * Every source is fetched with Promise.allSettled so one failure only
 * degrades its own card.
 */
function Dashboard({ navigateTo }) {
  const { user } = useAuth();
  const [state, setState] = useState({
    loading: true,
    error: "",
    summary: null,
    properties: [],
    orders: [],
    notifications: [],
    inspections: [],
    partial: {},
  });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: "" }));

    const [summary, props, orders, notes, inspections] = await Promise.allSettled([
      getDashboardSummary(),
      getProperties("mine=1"),
      getMyOrders(),
      getNotifications(),
      getMyVisits(),
    ]);

    const partial = {};
    const pick = (res, key, fallback) => {
      if (res.status === "fulfilled") return res.value;
      partial[key] = res.reason?.message || "Unavailable";
      return fallback;
    };

    setState({
      loading: false,
      error:
        summary.status === "rejected" && props.status === "rejected"
          ? summary.reason?.message || "Unable to load your dashboard."
          : "",
      summary: pick(summary, "summary", null),
      properties: asList(pick(props, "properties", [])),
      orders: asList(pick(orders, "orders", [])),
      notifications: asList(pick(notes, "notifications", [])),
      inspections: asList(pick(inspections, "inspections", [])),
      partial,
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Fall back to deriving the three blocks from raw lists if /summary/ failed
  // or came back in an unexpected shape.
  const blocks = useMemo(() => {
    const s = state.summary;
    if (s && s.properties && s.verification && s.secure_property) {
      return { membership: {}, ...s };
    }
    const p = state.properties;
    const o = state.orders;
    const by = (s) => p.filter((x) => (x.verification_status || "pending") === s).length;
    const freeUsed = Math.min(p.length, FREE_LISTING_LIMIT);
    return {
      properties: {
        total: p.length,
        approved: by("approved"),
        pending: by("pending"),
        in_review: by("in_review"),
        rejected: by("rejected"),
      },
      verification: {
        submitted: p.length,
        documents_received: 0,
        in_verification: by("in_review"),
        approved: by("approved"),
        rejected: by("rejected"),
        latest: p[0]
          ? {
              property_id: p[0].id,
              title: p[0].title,
              verification_status: p[0].verification_status,
              timeline: p[0].verification_timeline || [],
            }
          : null,
      },
      secure_property: {
        protected: o.filter((x) => x.status === "active" && x.payment_status === "paid").length,
        assessment_pending: 0,
        payment_pending: o.filter(
          (x) => x.payment_status !== "paid" && x.status !== "cancelled"
        ).length,
        active_protection: o.filter((x) => x.status === "active").length,
      },
      membership: {
        free_limit: FREE_LISTING_LIMIT,
        free_used: freeUsed,
        free_remaining: Math.max(FREE_LISTING_LIMIT - freeUsed, 0),
        has_marketplace_membership: false,
      },
    };
  }, [state]);

  const recentOrders = state.orders.slice(0, 5);
  const recentProps = state.properties.slice(0, 4);
  const recentNotes = state.notifications.slice(0, 5);
  const nextInspection = state.inspections
    .filter((i) => i.status === "scheduled")
    .sort((a, b) => (`${a.visit_date}${a.start_time}` > `${b.visit_date}${b.start_time}` ? 1 : -1))[0];
  const spent = state.orders
    .filter((o) => o.payment_status === "paid")
    .reduce((sum, o) => sum + Number(o.amount || 0), 0);

  const firstName = (user?.name || "there").split(" ")[0];

  return (
    <AppShell active="dashboard" navigateTo={navigateTo} title="Dashboard">
      <PageHeader
        title={`Welcome back, ${firstName} 👋`}
        subtitle="Your Property Marketplace listings, their legal verification, and any Property Protection you've activated."
        actions={
          <>
            <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("add-property")}>
              <Plus size={16} /> Post property
            </button>
            <button className="hm-btn" onClick={() => navigateTo("security")}>
              Start Protection <ArrowRight size={16} />
            </button>
          </>
        }
      />

      {state.loading ? (
        <StatSkeleton count={4} />
      ) : state.error ? (
        <ErrorState message={state.error} onRetry={load} />
      ) : (
        <>
          {/* ============ MODULE 1 — PROPERTY MARKETPLACE ============ */}
          <section className="dash-mod dash-mod--properties">
            <header className="dash-mod__head">
              <span className="dash-mod__icon"><Building2 size={18} /></span>
              <div>
                <h2>{SERVICE_NAMES.MARKETPLACE}</h2>
                <p>Your listings, free-listing usage, and where each one stands.</p>
              </div>
              <div className="dash-mod__cta">
                <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("properties")}>
                  View Marketplace
                </button>
                <button className="hm-btn" onClick={() => navigateTo("add-property")}>
                  <Plus size={15} /> Post Property
                </button>
              </div>
            </header>
            <div className="ap-grid ap-grid--stats dash-stats-4">
              <StatCard icon={Building2} tone="blue" value={pad2(blocks.properties.total)} label="My listings" />
              <StatCard
                icon={CheckCircle2}
                tone="green"
                value={`${Math.min(blocks.membership.free_used ?? 0, FREE_LISTING_LIMIT)}/${blocks.membership.free_limit ?? FREE_LISTING_LIMIT}`}
                label="Free listings used"
              />
              <StatCard icon={Clock3} tone="amber" value={pad2(blocks.membership.free_remaining ?? 0)} label="Free listings remaining" />
              <StatCard icon={XCircle} tone="violet" value={pad2(blocks.properties.rejected)} label="Verification declined" />
            </div>
            {!blocks.membership.can_post_property && (
              <div className="hm-alert hm-alert--info" style={{ marginTop: 12 }}>
                Your 5 free property listings have been used.{" "}
                <button className="au-link-btn" onClick={() => navigateTo("memberships")}>
                  Choose a membership plan
                </button>{" "}
                to continue posting properties.
              </div>
            )}
          </section>

          {/* ============ MODULE 2 — PROPERTY VERIFICATION ============ */}
          <section className="dash-mod dash-mod--verification">
            <header className="dash-mod__head">
              <span className="dash-mod__icon"><BadgeCheck size={18} /></span>
              <div>
                <h2>{SERVICE_NAMES.VERIFICATION}</h2>
                <p>Legal/document verification, tracked by our legal verification team.</p>
              </div>
              <div className="dash-mod__cta">
                <button className="hm-btn" onClick={() => navigateTo("verification")}>
                  Track Verification
                </button>
              </div>
            </header>
            <div className="dash-veri">
              <div className="ap-grid ap-grid--stats dash-stats-4">
                <StatCard icon={ClipboardCheck} tone="blue" value={pad2(blocks.verification.submitted)} label="Submitted" />
                <StatCard icon={CheckCircle2} tone="green" value={pad2(blocks.verification.approved)} label="Approved" />
                <StatCard icon={Clock3} tone="amber" value={pad2(blocks.verification.in_verification)} label="In verification" />
                <StatCard icon={XCircle} tone="violet" value={pad2(blocks.verification.rejected)} label="Rejected" />
              </div>

              {blocks.verification.latest ? (
                <Card
                  className="dash-track"
                  title={`Latest — ${blocks.verification.latest.title}`}
                  action={
                    <CardLink onClick={() => navigateTo("verification")}>Open</CardLink>
                  }
                >
                  <VerificationTimeline
                    steps={blocks.verification.latest.timeline || []}
                    compact
                  />
                </Card>
              ) : (
                <Card className="dash-track">
                  <EmptyState
                    icon={BadgeCheck}
                    title="No properties under verification"
                    message="Add a property and upload its documents to begin."
                    action={
                      <button className="hm-btn" onClick={() => navigateTo("add-property")}>
                        <Plus size={15} /> Add Property
                      </button>
                    }
                  />
                </Card>
              )}
            </div>
          </section>

          {/* ============ MODULE 3 — PROPERTY PROTECTION ============ */}
          <section className="dash-mod dash-mod--secure">
            <header className="dash-mod__head">
              <span className="dash-mod__icon"><ShieldHalf size={18} /></span>
              <div>
                <h2>{SERVICE_NAMES.PROTECTION}</h2>
                <p>Protect a property through HOMLYO — separate from listing and legal verification.</p>
              </div>
              <div className="dash-mod__cta">
                <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("security")}>
                  View Protection
                </button>
                <button className="hm-btn" onClick={() => navigateTo("security")}>
                  <ShieldCheck size={15} /> Start Protection
                </button>
              </div>
            </header>
            <div className="ap-grid ap-grid--stats dash-stats-4">
              <StatCard icon={ShieldCheck} tone="green" value={pad2(blocks.secure_property.protected)} label="Protected properties" />
              <StatCard icon={ClipboardCheck} tone="amber" value={pad2(blocks.secure_property.assessment_pending)} label="Assessment pending" />
              <StatCard icon={Clock3} tone="amber" value={pad2(blocks.secure_property.payment_pending)} label="Payment pending" />
              <StatCard icon={ShieldCheck} tone="blue" value={pad2(blocks.secure_property.active_protection)} label="Active protection" />
            </div>
          </section>

          {/* ============ MODULE 4 — MEMBERSHIPS ============ */}
          <section className="dash-mod dash-mod--memberships">
            <header className="dash-mod__head">
              <span className="dash-mod__icon"><Crown size={18} /></span>
              <div>
                <h2>Memberships</h2>
                <p>Service-specific entitlements for Marketplace, Verification and Protection.</p>
              </div>
              <div className="dash-mod__cta">
                <button className="hm-btn" onClick={() => navigateTo("memberships")}>
                  View Membership Plans <ArrowRight size={15} />
                </button>
              </div>
            </header>
            <div className="ap-grid ap-grid--stats dash-stats-4">
              <StatCard
                icon={Building2}
                tone={blocks.membership.has_marketplace_membership ? "green" : "amber"}
                value={blocks.membership.has_marketplace_membership ? "Active" : "None"}
                label="Marketplace membership"
              />
              <StatCard
                icon={BadgeCheck}
                tone={blocks.membership.has_verification_membership ? "green" : "amber"}
                value={blocks.membership.has_verification_membership ? "Active" : "None"}
                label="Verification membership"
              />
              <StatCard
                icon={ShieldHalf}
                tone={blocks.membership.has_protection_membership ? "green" : "amber"}
                value={blocks.membership.has_protection_membership ? "Active" : "None"}
                label="Protection membership"
              />
              <StatCard icon={Crown} tone="blue" value={pad2(blocks.membership.free_remaining ?? 0)} label="Free listings left" />
            </div>
          </section>
        </>
      )}

      {/* ============ RECENT ACTIVITY ============ */}
      <div className="ap-grid ap-grid--2" style={{ marginTop: 24 }}>
        <Card
          title="Recent orders & payments"
          action={<CardLink onClick={() => navigateTo("orders")}>View all</CardLink>}
        >
          {state.loading ? (
            <ListSkeleton rows={4} />
          ) : state.partial.orders ? (
            <ErrorState message="Orders couldn't be loaded." onRetry={load} />
          ) : recentOrders.length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="No orders yet"
              message="Start a Property Protection assessment for one of your properties."
              action={
                <button className="hm-btn" onClick={() => navigateTo("security")}>
                  Start Protection
                </button>
              }
            />
          ) : (
            <div className="ap-table-wrap">
              <table className="ap-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Plan</th>
                    <th>Amount</th>
                    <th>Payment</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((o) => (
                    <tr key={o.order_id} style={{ cursor: "pointer" }} onClick={() => navigateTo("orders")}>
                      <td style={{ fontWeight: 600 }}>{o.order_id}</td>
                      <td>{o.plan_name || "Security plan"}</td>
                      <td>{inr(o.amount)}</td>
                      <td><Badge status={o.payment_status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="dash-spent">
                <IndianRupee size={13} /> {inr(spent)} paid across {state.orders.length}{" "}
                {state.orders.length === 1 ? "order" : "orders"}
              </p>
            </div>
          )}
        </Card>

        <div className="ap-grid" style={{ gap: 24 }}>
          <Card title="Upcoming inspection">
            {state.loading ? (
              <ListSkeleton rows={2} />
            ) : nextInspection ? (
              <div>
                <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
                  <span className="ap-listrow__icon"><ClipboardCheck size={18} /></span>
                  <div>
                    <strong style={{ color: "var(--hm-navy)" }}>
                      {nextInspection.property?.title || "Property inspection"}
                    </strong>
                    <div style={{ color: "var(--hm-text-muted)", fontSize: "var(--hm-fs-sm)" }}>
                      {fmtDate(nextInspection.visit_date)}
                      {nextInspection.start_time ? " · " : ""}
                      {nextInspection.start_time && <AppointmentTime visit={nextInspection} />}
                    </div>
                  </div>
                </div>
                <Badge status={nextInspection.status} />
                <button
                  className="hm-btn hm-btn--ghost hm-btn--block"
                  style={{ marginTop: 14 }}
                  onClick={() => navigateTo("inspections")}
                >
                  View inspections
                </button>
              </div>
            ) : (
              <EmptyState
                icon={ClipboardCheck}
                title="Nothing scheduled"
                message="Inspections appear here once a security assessment is booked."
              />
            )}
          </Card>

          <Card
            title="Recent notifications"
            action={<CardLink onClick={() => navigateTo("notifications")}>View all</CardLink>}
          >
            {state.loading ? (
              <ListSkeleton rows={3} />
            ) : recentNotes.length === 0 ? (
              <EmptyState icon={Bell} title="You're all caught up" />
            ) : (
              <div className="ap-list">
                {recentNotes.map((n) => (
                  <div className="ap-listrow" key={n.id}>
                    <span className="ap-listrow__icon">
                      {n.notification_type === "payment" ? (
                        <IndianRupee size={16} />
                      ) : n.notification_type === "property" ? (
                        <Building2 size={16} />
                      ) : n.notification_type === "security" ? (
                        <ShieldCheck size={16} />
                      ) : (
                        <Bell size={16} />
                      )}
                    </span>
                    <div className="ap-listrow__body">
                      <strong>{n.title}</strong>
                      <span>{n.message}</span>
                    </div>
                    <time>{fmtDate(n.created_at)}</time>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* ---- Admin: Property Protection inspection queue ---- */}
      {canManageAssessments(user) && (
        <div style={{ marginTop: 24 }}>
          <AdminAssessmentQueue />
        </div>
      )}

      {/* ---- Recent properties ---- */}
      <Card
        title="My properties"
        action={<CardLink onClick={() => navigateTo("properties")}>View all</CardLink>}
        style={{ marginTop: 24 }}
      >
        {state.loading ? (
          <ListSkeleton rows={3} />
        ) : state.partial.properties ? (
          <ErrorState message="Properties couldn't be loaded." onRetry={load} />
        ) : recentProps.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No properties yet"
            message="Post a property — it's listed in the Marketplace immediately. Verification and Protection are optional."
            action={
              <button className="hm-btn" onClick={() => navigateTo("add-property")}>
                <Plus size={15} /> Add Property
              </button>
            }
          />
        ) : (
          <div className="ap-propgrid">
            {recentProps.map((p) => (
              <button
                key={p.id}
                className="ap-prop"
                style={{ cursor: "pointer", textAlign: "left", border: "1px solid var(--hm-border)" }}
                onClick={() => navigateTo("property-details", p.id)}
              >
                <div className="ap-prop__media">
                  {mediaUrl(p.image) ? (
                    <PropertyImage property={p} />
                  ) : (
                    <div className="ap-prop__ph">🏠</div>
                  )}
                  <span className="ap-prop__tag">
                    <Badge status={p.verification_status || (p.is_verified ? "approved" : "pending")}>
                      {p.is_verified ? "Verified" : (p.verification_status || "pending").replace("_", " ")}
                    </Badge>
                  </span>
                </div>
                <div className="ap-prop__body">
                  <h3>{p.title}</h3>
                  <span className="ap-prop__loc">
                    {p.city ? `${p.city}, ${p.state}` : p.location || "—"}
                  </span>
                  <span className="ap-prop__price">{inr(p.price)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>
    </AppShell>
  );
}

export default Dashboard;
