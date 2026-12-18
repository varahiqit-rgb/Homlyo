import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  MapPin,
  BedDouble,
  Bath,
  Ruler,
  ShieldCheck,
  CheckCircle2,
  Clock3,
  XCircle,
  Pencil,
  MessageCircle,
  CircleSlash,
  Send,
  Headset,
  MessagesSquare,
} from "lucide-react";

import "./PropertyDetails.css";

import AppShell from "../../ui/AppShell";
import Card from "../../ui/Card";
import Badge from "../../ui/Badge";
import VerificationTimeline from "../../ui/VerificationTimeline";
import { EmptyState, ErrorState, Skeleton } from "../../ui/States";

import { useAuth } from "../../../auth/AuthContext";
import { canReviewVerification } from "../../../utils/auth";
import { getPropertyDetails, verifyProperty, contactPropertyOwner } from "../../../api/propertyApi";
import { readNavPayload, safeSessionSet, safeSessionGet, parseJSON } from "../../../utils/storage";
import { formatDate } from "../../../utils/format";
import { PURPOSE_LABELS } from "../../../constants/categories";
import Price from "../../ui/Price";
import PerSqft from "../../ui/PerSqft";
import { Amenities, FloorPlans, PropertyGallery } from "./PropertyFacts";
import { factRows } from "./factRows";
import { RESIDENTIAL_TYPES } from "../../../constants/categories";
import { openChat } from "../../../api/chatApi";
import { displayLabel } from "../../../utils/displayLabel";
import { propertyTypeLabel } from "../../../constants/finder";

const VERIFY_UI = {
  approved: { icon: CheckCircle2, label: "Legally verified", tone: "verified" },
  not_requested: { icon: CircleSlash, label: "Verification not requested", tone: "not_requested" },
  pending: { icon: Clock3, label: "Verification requested", tone: "pending" },
  in_review: { icon: Clock3, label: "Under review by the legal team", tone: "in_review" },
  rejected: { icon: XCircle, label: "Verification declined", tone: "rejected" },
};

/**
 * Property details. The id is passed via navigateTo("property-details", id)
 * and stashed in sessionStorage; we also fall back to the legacy
 * "selected_property" object so old links keep working.
 *
 * Verification status is DISPLAY ONLY - the backend is the sole authority.
 * The admin verify panel calls the admin-only endpoint; a non-admin can't
 * even see it, and the server rejects it regardless.
 */
function PropertyDetails({ navigateTo }) {
  const { user } = useAuth();

  const propertyId = useMemo(() => {
    const payload = readNavPayload();
    if (payload != null && payload !== "") return payload;
    const legacy = parseJSON(safeSessionGet("selected_property"));
    return legacy?.id ?? null;
  }, []);

  const [property, setProperty] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ready | error | missing
  const [error, setError] = useState("");

  // admin verify panel
  const isAdmin = canReviewVerification(user);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminMsg, setAdminMsg] = useState("");
  const [rejectReason, setRejectReason] = useState("");

  // contact owner
  const [contactOpen, setContactOpen] = useState(false);
  const [contactMessage, setContactMessage] = useState("");
  const [contactBusy, setContactBusy] = useState(false);
  const [contactMsg, setContactMsg] = useState("");
  const [contactError, setContactError] = useState("");

  const load = useCallback(async () => {
    if (!propertyId) {
      setStatus("missing");
      return;
    }
    setStatus("loading");
    setError("");
    try {
      setProperty(await getPropertyDetails(propertyId));
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load this property.");
      setStatus("error");
    }
  }, [propertyId]);

  useEffect(() => {
    load();
  }, [load]);

  const secureThis = () => {
    // Hand the chosen property to the Security Plans flow.
    safeSessionSet(
      "homlyo_selected_property",
      JSON.stringify({ id: property.id, title: property.title })
    );
    navigateTo("security-plans", property.id);
  };

  const runVerify = async (action) => {
    setAdminBusy(true);
    setAdminMsg("");
    try {
      const updated = await verifyProperty(
        property.id,
        action,
        action === "reject" ? rejectReason : ""
      );
      setProperty(updated);
      setAdminMsg(`Property ${action === "reject" ? "rejected" : action === "approve" ? "approved" : "moved to review"}.`);
      setRejectReason("");
    } catch (err) {
      setAdminMsg(err?.message || "Action failed.");
    } finally {
      setAdminBusy(false);
    }
  };

  const sendContact = async () => {
    setContactBusy(true);
    setContactError("");
    setContactMsg("");
    try {
      await contactPropertyOwner(property.id, contactMessage);
      setContactMsg("Your message has been sent to the property owner.");
      setContactMessage("");
    } catch (err) {
      setContactError(err?.message || "Could not send your message. Please try again.");
    } finally {
      setContactBusy(false);
    }
  };

  const vStatus = property?.verification_status || (property?.is_verified ? "approved" : "not_requested");
  const vui = VERIFY_UI[vStatus] || VERIFY_UI.not_requested;
  const listerWord = property?.listed_by === "builder" ? "builder" : property?.listed_by === "agent" ? "agent" : "owner";

  return (
    <AppShell active="properties" navigateTo={navigateTo} title="Property details">
      <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("properties")}>
        <ArrowLeft size={16} /> Back to properties
      </button>

      <div style={{ marginTop: 16 }}>
        {status === "loading" && (
          <div className="ap-grid ap-grid--2">
            <Skeleton h={320} r={16} />
            <div className="ap-grid" style={{ gap: 12 }}>
              <Skeleton h={28} w="60%" />
              <Skeleton h={16} w="40%" />
              <Skeleton h={80} />
              <Skeleton h={44} />
            </div>
          </div>
        )}

        {status === "missing" && (
          <EmptyState
            title="No property selected"
            message="Open a property from the list to see its details."
            action={
              <button className="hm-btn" onClick={() => navigateTo("properties")}>
                Browse properties
              </button>
            }
          />
        )}

        {status === "error" && <ErrorState message={error} onRetry={load} />}

        {status === "ready" && property && (
          <div className="pd-grid">
            {/* Media + facts */}
            <div>
              <PropertyGallery property={property} />

              <Card title="About this property" style={{ marginTop: 20 }}>
                <p style={{ margin: 0, color: "var(--hm-text-muted)", whiteSpace: "pre-wrap" }}>
                  {property.description || "No description provided."}
                </p>
              </Card>

              <Card title="Property facts" style={{ marginTop: 20 }}>
                <dl className="pd-facts">
                  {factRows(property).map(([k, v]) => (
                    <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
                  ))}
                </dl>
              </Card>

              {((property.amenities || []).length > 0 || property.nearby_facilities) && (
                <Card title="Amenities" style={{ marginTop: 20 }}>
                  <Amenities property={property} />
                </Card>
              )}

              {(property.gallery || []).some((g) => g.kind === "floor_plan") && (
                <Card title="Floor plans" style={{ marginTop: 20 }}>
                  <FloorPlans property={property} />
                </Card>
              )}
            </div>

            {/* Summary + actions */}
            <div className="ap-grid" style={{ gap: 20, alignContent: "start" }}>
              <Card>
                <div className="pd-titlerow">
                  <h1>{property.title}</h1>
                  <Badge status={vui.tone}>{vui.label}</Badge>
                  {property.is_protected && <Badge status="active">Protection active</Badge>}
                </div>
                <p className="hm-disclaimer" style={{ color: "var(--hm-text-muted)", fontSize: "var(--hm-fs-xs)", margin: "4px 0 0" }}>
                  Marketplace listing does not automatically mean legal verification or property protection has been completed.
                </p>
                <p className="pd-loc">
                  <MapPin size={15} />{" "}
                  {[property.location, property.locality, property.city, property.state]
                    .filter(Boolean)
                    .join(", ")}
                  {property.pincode ? ` - ${property.pincode}` : ""}
                </p>
                <div className="pd-pricerow">
                  <Price amount={property.price} className="pd-price" />
                  {property.purpose === "rent" && <span className="pd-price__unit">per month</span>}
                  {property.purpose === "lease" && <span className="pd-price__unit">lease amount</span>}
                  <PerSqft property={property} />
                </div>

                <div className="pd-specs">
                  {RESIDENTIAL_TYPES.includes(property.property_type) && (
                    <>
                      <span><BedDouble size={16} aria-hidden="true" /> {property.bedrooms} Bedrooms</span>
                      <span><Bath size={16} aria-hidden="true" /> {property.bathrooms} Bathrooms</span>
                    </>
                  )}
                  <span><Ruler size={16} aria-hidden="true" /> {Number(property.area).toLocaleString("en-IN")} sq.ft</span>
                </div>

                <dl className="ap-dl" style={{ marginTop: 16 }}>
                  <div><dt>Type</dt><dd>{propertyTypeLabel(property.property_type) || displayLabel(property.property_type_display) || property.property_type}</dd></div>
                  <div><dt>Purpose</dt><dd>{PURPOSE_LABELS[property.purpose] || displayLabel(property.purpose_display) || property.purpose}</dd></div>
                  <div><dt>Listing status</dt><dd>{{ available: "Available", sold: "Sold", rented: "Rented / leased" }[property.status] || property.status}</dd></div>
                  <div><dt>Listed</dt><dd>{formatDate(property.created_at)}</dd></div>
                  {property.pincode && <div><dt>PIN code</dt><dd>{property.pincode}</dd></div>}
                  <div><dt>Country</dt><dd>India</dd></div>
                </dl>

                {vStatus === "rejected" && property.rejection_reason && (
                  <div className="hm-alert hm-alert--error" style={{ marginTop: 14 }}>
                    Legal team note: {property.rejection_reason}
                  </div>
                )}

                <button className="hm-btn hm-btn--lg hm-btn--block" style={{ marginTop: 18 }} onClick={secureThis}>
                  <ShieldCheck size={18} /> Protect this property
                </button>

                {/* Contact owner: not shown to the owner viewing their own
                    listing. The server also rejects self-contact. */}
                {!property.is_owner && (
                  <button
                    className="hm-btn hm-btn--ghost hm-btn--block"
                    style={{ marginTop: 10 }}
                    onClick={() => {
                      setContactMsg("");
                      setContactError("");
                      setContactOpen(true);
                    }}
                  >
                    <MessageCircle size={16} /> Contact Owner
                  </button>
                )}

                {/* Live chat + in-app voice call with the lister (their number
                    stays private). This page used to offer only the support
                    chat below, so members wrote to HOMLYO support believing
                    they were messaging the owner, and the owner never saw it. */}
                {!property.is_owner && (
                  <button
                    className="hm-btn hm-btn--ghost hm-btn--block"
                    style={{ marginTop: 10 }}
                    onClick={() => openChat({ property: { id: property.id, title: property.title }, withLister: true })}
                  >
                    <MessagesSquare size={16} /> Live chat &amp; voice call with the {listerWord}
                  </button>
                )}

                {/* Questions to the HOMLYO team (not the lister) about this
                    listing - verification, protection, process. */}
                <button
                  className="hm-btn hm-btn--ghost hm-btn--block"
                  style={{ marginTop: 10 }}
                  onClick={() => openChat({ property: { id: property.id, title: property.title } })}
                >
                  <Headset size={16} /> Ask the HOMLYO team about this property
                </button>

                {/* Owner-only: edit. The server also enforces IsOwnerOrAdmin
                    on PATCH, so this is a convenience, not the guard. */}
                {property.is_owner && (
                  <button
                    className="hm-btn hm-btn--ghost hm-btn--block"
                    style={{ marginTop: 10 }}
                    onClick={() => navigateTo("edit-property", property.id)}
                  >
                    <Pencil size={16} /> Edit this property
                  </button>
                )}
              </Card>

              {/* Verification tracker — owner & admin only. Display-only:
                  the steps are computed server-side and can't be advanced
                  from here. */}
              {(property.is_owner || isAdmin) &&
                Array.isArray(property.verification_timeline) &&
                property.verification_timeline.length > 0 && (
                  <Card
                    title="Verification"
                    action={
                      property.is_owner && (
                        <button
                          type="button"
                          className="ap-card__link"
                          onClick={() => navigateTo("verification", property.id)}
                        >
                          Manage
                        </button>
                      )
                    }
                  >
                    {vStatus === "not_requested" ? (
                      <div className="pd-optin">
                        <p>Verification is optional and hasn't been requested for this listing.</p>
                        {property.is_owner && (
                          <button className="hm-btn hm-btn--ghost" onClick={() => navigateTo("verification", property.id)}>
                            <Send size={15} aria-hidden="true" /> Request verification
                          </button>
                        )}
                      </div>
                    ) : (
                      <VerificationTimeline steps={property.verification_timeline} compact />
                    )}
                  </Card>
                )}

              {/* Admin-only verification controls */}
              {isAdmin && vStatus === "not_requested" && (
                <Card title="Admin · Verification">
                  <p style={{ margin: 0, color: "var(--hm-text-muted)", fontSize: "var(--hm-fs-sm)" }}>
                    The owner hasn't requested verification, so there is nothing to review.
                  </p>
                </Card>
              )}
              {isAdmin && vStatus !== "not_requested" && (
                <Card title="Admin · Verification">
                  <p style={{ marginTop: 0, color: "var(--hm-text-muted)", fontSize: "var(--hm-fs-sm)" }}>
                    Current status: <Badge status={vui.tone}>{vui.label}</Badge>
                  </p>
                  <div className="hm-field">
                    <label className="hm-label" htmlFor="pd-reject-reason">
                      Rejection reason (required to reject)
                    </label>
                    <input
                      id="pd-reject-reason"
                      className="hm-input"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="e.g. documents unclear"
                    />
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                    <button className="hm-btn hm-btn--ghost" disabled={adminBusy} onClick={() => runVerify("start_review")}>
                      Start review
                    </button>
                    <button className="hm-btn" disabled={adminBusy} onClick={() => runVerify("approve")}>
                      Approve
                    </button>
                    <button
                      className="hm-btn"
                      style={{ background: "var(--hm-danger)", borderColor: "var(--hm-danger)" }}
                      disabled={adminBusy || !rejectReason.trim()}
                      onClick={() => runVerify("reject")}
                    >
                      Reject
                    </button>
                  </div>
                  {adminMsg && (
                    <p style={{ marginBottom: 0, marginTop: 12, fontSize: "var(--hm-fs-sm)", color: "var(--hm-text-muted)" }}>
                      {adminMsg}
                    </p>
                  )}
                </Card>
              )}
            </div>
          </div>
        )}
      </div>

      {contactOpen && (
        <div
          className="ap-modal-scrim"
          onMouseDown={(e) => e.target === e.currentTarget && setContactOpen(false)}
        >
          <div className="ap-modal" role="dialog" aria-modal="true" aria-label="Contact owner">
            <button
              className="ap-modal__close"
              aria-label="Close"
              onClick={() => setContactOpen(false)}
            >
              ×
            </button>
            <h2>Contact owner</h2>
            <p style={{ color: "var(--hm-text-muted)", margin: "0.25rem 0 0" }}>
              Your message is relayed through HOMLYO - your phone/email is never shared directly.
            </p>

            {contactMsg ? (
              <div className="hm-alert hm-alert--success" role="status" style={{ marginTop: 14 }}>
                {contactMsg}{" "}
                <button type="button" className="au-link-btn" onClick={() => navigateTo("enquiries")}>
                  View your enquiries
                </button>
              </div>
            ) : (
              <div className="hm-field" style={{ marginTop: 14 }}>
                <label className="hm-label" htmlFor="pd-contact-message">
                  Your message
                </label>
                <textarea
                  id="pd-contact-message"
                  className="hm-input"
                  rows={4}
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  placeholder={`I'm interested in "${property?.title || "this property"}"...`}
                />
                {contactError && (
                  <p style={{ color: "var(--hm-danger)", fontSize: "var(--hm-fs-sm)", marginTop: 6 }}>
                    {contactError}
                  </p>
                )}
              </div>
            )}

            <div className="ap-modal__actions" style={{ flexWrap: "wrap" }}>
              <button className="hm-btn hm-btn--ghost" onClick={() => setContactOpen(false)}>
                {contactMsg ? "Close" : "Cancel"}
              </button>
              {!contactMsg && (
                <button
                  className="hm-btn"
                  disabled={contactBusy || contactMessage.trim().length < 5}
                  onClick={sendContact}
                >
                  {contactBusy ? "Sending..." : "Send message"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default PropertyDetails;
