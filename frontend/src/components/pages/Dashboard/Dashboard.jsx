import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Bookmark,
  Building2,
  CheckCircle2,
  Crown,
  Inbox,
  Plus,
  Search,
  Send,
  ShieldHalf,
} from "lucide-react";

import "./Dashboard.css";
import "../../listings/listings.css";

import AppShell from "../../ui/AppShell";
import Card, { CardLink, PageHeader, StatCard } from "../../ui/Card";
import PropertyCard from "../../ui/PropertyCard";
import { CardSkeletonGrid, EmptyState, ErrorState, StatSkeleton } from "../../ui/States";
import AdminAssessmentQueue from "./AdminAssessmentQueue";
import Badge from "../../ui/Badge";

import { useAuth } from "../../../auth/AuthContext";
import { canManageAssessments } from "../../../utils/auth";
import { getDashboardSummary, getPropertyServices } from "../../../api/dashboardApi";
import { getProperties, getPropertyCategories } from "../../../api/propertyApi";
import { FREE_LISTING_LIMIT, SERVICE_NAMES } from "../../../constants/serviceNames";
import { RENT_LEASE_LABEL } from "../../../constants/categories";
import { LISTING_TABS } from "../../../constants/finder";
import { asList, formatDateTime } from "../../../utils/format";
import { displayLabel } from "../../../utils/displayLabel";

const PURPOSE_ROWS = [
  { key: "sale", label: "For sale" },
  { key: "rent", label: RENT_LEASE_LABEL },
  { key: "use", label: "Personal use" },
];

const ACTIVITY = {
  listing_created: { Icon: Building2, page: "property-details" },
  enquiry_received: { Icon: Inbox, page: "enquiries" },
  enquiry_sent: { Icon: Send, page: "enquiries" },
  property_saved: { Icon: Bookmark, page: "property-details" },
};

/**
 * DASHBOARD OVERVIEW - the signed-in user's own numbers and recent
 * activity, all from GET /api/dashboard/summary/ (scoped server-side to
 * request.user), plus their newest listings and the live marketplace
 * category counts. Nothing is invented: every number, row and card comes
 * from a stored record, and each block has its own empty / error state.
 */
function Dashboard({ navigateTo }) {
  const { user } = useAuth();
  const [state, setState] = useState({
    status: "loading", summary: null, listings: [], categories: null, services: null, partial: {},
  });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: "loading" }));
    const [summary, listings, categories, services] = await Promise.allSettled([
      getDashboardSummary(),
      getProperties("mine=1&page_size=4"),
      getPropertyCategories(),
      getPropertyServices(),
    ]);
    setState({
      status: summary.status === "fulfilled" ? "ready" : "error",
      error: summary.status === "rejected" ? summary.reason?.message || "Unable to load your dashboard." : "",
      summary: summary.status === "fulfilled" ? summary.value : null,
      listings: listings.status === "fulfilled" ? asList(listings.value) : [],
      categories: categories.status === "fulfilled" ? categories.value : null,
      services: services.status === "fulfilled" ? services.value : null,
      partial: { listings: listings.status === "rejected", services: services.status === "rejected" },
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const s = state.summary;
  const firstName = (user?.name || "there").split(" ")[0];
  const loading = state.status === "loading";

  return (
    <AppShell active="dashboard" navigateTo={navigateTo} title="Dashboard">
      <PageHeader
        title={`Welcome back, ${firstName}`}
        subtitle="Your listings, enquiries and saved properties at a glance."
        actions={
          <>
            <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("properties")}>
              <Search size={16} /> Property Finder
            </button>
            <button className="hm-btn" onClick={() => navigateTo("add-property")}>
              <Plus size={16} /> List a property
            </button>
          </>
        }
      />

      {loading && !s ? (
        <StatSkeleton count={4} />
      ) : state.status === "error" ? (
        <ErrorState message={state.error} onRetry={load} />
      ) : (
        <>
          <div className="ap-grid ap-grid--stats dash-stats-4" aria-label="Overview">
            <StatCard icon={Building2} tone="blue" value={s.properties.total} label="My listings" />
            <StatCard icon={CheckCircle2} tone="green" value={s.listings?.by_status?.available ?? 0} label="Available now" />
            <StatCard
              icon={Inbox}
              tone="amber"
              value={s.enquiries?.received_new ?? 0}
              label={`New enquiries (${s.enquiries?.received ?? 0} received)`}
            />
            <StatCard icon={Bookmark} tone="violet" value={s.saved?.total ?? 0} label="Saved properties" />
          </div>

          {s.membership && s.membership.can_post_property === false && (
            <div className="hm-alert hm-alert--info" style={{ marginTop: 12 }}>
              Your {s.membership.free_limit ?? FREE_LISTING_LIMIT} free listings have been used.{" "}
              <button className="au-link-btn" onClick={() => navigateTo("memberships")}>
                Choose a membership plan
              </button>{" "}
              to keep posting.
            </div>
          )}

          <div className="dash-cols">
            <Card
              title="My listings by purpose"
              action={<CardLink onClick={() => navigateTo("my-properties")}>Manage</CardLink>}
            >
              {s.properties.total === 0 ? (
                <EmptyState
                  icon={Building2}
                  title="No listings yet"
                  message="Post a property and it's live in the marketplace right away."
                  action={
                    <button className="hm-btn" onClick={() => navigateTo("add-property")}>
                      <Plus size={15} /> List a property
                    </button>
                  }
                />
              ) : (
                <>
                  <ul className="dash-bars">
                    {PURPOSE_ROWS.filter((r) => r.key !== "use" || s.listings?.by_purpose?.use).map((r) => {
                      const n = (s.listings?.by_purpose?.[r.key] ?? 0) + (r.key === "rent" ? s.listings?.by_purpose?.lease ?? 0 : 0);
                      const pct = s.properties.total ? Math.round((n / s.properties.total) * 100) : 0;
                      return (
                        <li key={r.key}>
                          <span className="dash-bars__label">{r.label}</span>
                          <span className="dash-bars__track" aria-hidden="true">
                            <span className="dash-bars__fill" style={{ width: `${pct}%` }} />
                          </span>
                          <span className="dash-bars__value">{n}</span>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="dash-note">
                    {s.listings?.by_status?.sold ?? 0} sold · {s.listings?.by_status?.rented ?? 0} rented or leased ·{" "}
                    {s.membership?.free_used ?? 0}/{s.membership?.free_limit ?? FREE_LISTING_LIMIT} free listings used
                  </p>
                </>
              )}
            </Card>

            <Card title="Recent activity">
              {(s.recent_activity || []).length === 0 ? (
                <EmptyState
                  icon={Inbox}
                  title="No activity yet"
                  message="Listings you post, enquiries and saved properties will show up here."
                />
              ) : (
                <ul className="ap-list dash-activity">
                  {s.recent_activity.map((a, i) => {
                    const meta = ACTIVITY[a.type] || ACTIVITY.listing_created;
                    const target = meta.page === "property-details" && !a.property_id ? null : meta.page;
                    return (
                      <li key={`${a.type}-${a.enquiry_id || a.property_id || i}-${a.at}`}>
                        <button
                          type="button"
                          className="ap-listrow dash-activity__row"
                          disabled={!target}
                          onClick={() => target && navigateTo(target, target === "property-details" ? a.property_id : undefined)}
                        >
                          <span className="ap-listrow__icon"><meta.Icon size={16} aria-hidden="true" /></span>
                          <span className="ap-listrow__body">
                            <strong>{a.title}</strong>
                            <span>{a.detail}</span>
                          </span>
                          <time dateTime={a.at}>{formatDateTime(a.at, { withYear: false })}</time>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}

      <Card
        title="My recent listings"
        action={<CardLink onClick={() => navigateTo("my-properties")}>View all</CardLink>}
        style={{ marginTop: 24 }}
      >
        {loading && state.listings.length === 0 ? (
          <CardSkeletonGrid count={2} />
        ) : state.partial.listings ? (
          <ErrorState message="Your listings couldn't be loaded." onRetry={load} />
        ) : state.listings.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="You haven't listed a property yet"
            message="Verification and protection are optional - add them later if you need them."
            action={
              <button className="hm-btn" onClick={() => navigateTo("add-property")}>
                <Plus size={15} /> List a property
              </button>
            }
          />
        ) : (
          <div className="ap-propgrid">
            {state.listings.map((p) => (
              <PropertyCard
                key={p.id}
                property={p}
                onOpen={(id) => navigateTo("property-details", id)}
                showOwnerTag
                isOwner
              />
            ))}
          </div>
        )}
      </Card>

      <Card
        title="Browse the marketplace"
        action={<CardLink onClick={() => navigateTo("marketplace")}>Open marketplace</CardLink>}
        style={{ marginTop: 24 }}
      >
        <div className="ls-tabs dash-cats">
          {LISTING_TABS.filter((t) => t.key).map((t) => {
            const n = state.categories?.find?.((c) => c.key === t.key)?.count;
            return (
              <button
                key={t.key}
                type="button"
                className="ls-tab"
                onClick={() => navigateTo(`marketplace?category=${t.key}`)}
              >
                {t.label}
                {typeof n === "number" && <span className="ls-tab__count">{n}</span>}
              </button>
            );
          })}
        </div>
      </Card>

      {s && (
        <section className="dash-services" aria-labelledby="dash-services-title">
          <h2 id="dash-services-title" className="dash-services__title">Your services</h2>
          <div className="ap-grid ap-grid--3 dash-services__grid">
            <Card title={SERVICE_NAMES.VERIFICATION}>
              <p className="dash-note">
                <BadgeCheck size={14} aria-hidden="true" /> {s.verification.approved} verified ·{" "}
                {s.verification.in_verification} in review · {s.verification.rejected} need attention
                {s.verification.not_requested ? <> · {s.verification.not_requested} not requested</> : null}
              </p>
              <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("verification")}>
                Track verification <ArrowRight size={15} />
              </button>
            </Card>
            <Card title={SERVICE_NAMES.PROTECTION}>
              <p className="dash-note">
                <ShieldHalf size={14} aria-hidden="true" /> {s.secure_property.protected} protected ·{" "}
                {s.secure_property.assessment_pending} assessment pending · {s.secure_property.payment_pending} payment
                pending
              </p>
              <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("security")}>
                View protection <ArrowRight size={15} />
              </button>
            </Card>
            <Card title="Memberships">
              <p className="dash-note">
                <Crown size={14} aria-hidden="true" />{" "}
                {s.membership?.has_marketplace_membership ? "Marketplace membership active" : "No active membership"} ·{" "}
                {s.membership?.free_remaining ?? 0} free listings left
              </p>
              <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("memberships")}>
                View plans <ArrowRight size={15} />
              </button>
            </Card>
          </div>
        </section>
      )}

      {s && s.properties.total > 0 && (
        <Card
          title="Services by listing"
          action={<CardLink onClick={() => navigateTo("my-properties")}>Manage</CardLink>}
          style={{ marginTop: 24 }}
        >
          {state.partial.services ? (
            <ErrorState message="Service statuses couldn't be loaded." onRetry={load} />
          ) : !state.services ? (
            <CardSkeletonGrid count={1} />
          ) : (
            <ul className="dash-svc" aria-label="Services by listing">
              {state.services.properties.slice(0, 6).map((row) => (
                <li key={row.id}>
                  <button type="button" className="dash-svc__title" onClick={() => navigateTo("property-details", row.id)}>
                    {row.title}
                  </button>
                  <span className="dash-svc__badges">
                    {/* Verification is a separate, opt-in service: no badge until requested. */}
                    {row.verification_status !== "not_requested" && (
                      <Badge status={row.verification_status}>{displayLabel(row.verification_display)}</Badge>
                    )}
                    {row.assessment && <Badge status={row.assessment.status}>{displayLabel(row.assessment.status_display)}</Badge>}
                    {row.protection.active && <Badge status="active">Protection active</Badge>}
                    {row.protection.awaiting_payment && <Badge status="payment_pending">Payment pending</Badge>}
                  </span>
                  <span className="dash-svc__actions">
                    {row.can_request_verification && (
                      <button type="button" className="ap-card__link" onClick={() => navigateTo("verification", row.id)}>
                        Request verification
                      </button>
                    )}
                    {row.can_request_assessment && (
                      <button type="button" className="ap-card__link" onClick={() => navigateTo("my-properties")}>
                        Request assessment
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {state.services && !state.services.payments_enabled && (
            <p className="dash-note">Protection plans can't be bought while online payments are switched off.</p>
          )}
        </Card>
      )}

      {canManageAssessments(user) && (
        <div style={{ marginTop: 24 }}>
          <AdminAssessmentQueue />
        </div>
      )}

    </AppShell>
  );
}

export default Dashboard;
