import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeCheck,
  CheckCircle2,
  Clock3,
  XCircle,
  Plus,
  Pencil,
  Upload,
  FileText,
  Download,
  RefreshCw,
  ShieldQuestion,
  ShieldAlert,
  Lock,
  Send,
  CircleSlash,
} from "lucide-react";

import "./Verification.css";

import AppShell from "../../ui/AppShell";
import Card, { PageHeader, StatCard, CardLink } from "../../ui/Card";
import StatusBadge from "../../ui/StatusBadge";
import VerificationTimeline from "../../ui/VerificationTimeline";
import ConfirmDialog from "../../ui/ConfirmDialog";
import { CardSkeletonGrid, EmptyState, ErrorState } from "../../ui/States";

import { useAuth } from "../../../auth/AuthContext";
import { canReviewVerification } from "../../../utils/auth";
import { apiGetAllPages, fetchAuthedBlobUrl } from "../../../api/api";
import {
  getPropertyVerification,
  uploadPropertyDocument,
  submitPropertyForVerification,
  reviewPropertyDocument,
  verifyProperty,
  patchProperty,
  requestVerification,
} from "../../../api/propertyApi";
import { readNavPayload } from "../../../utils/storage";

const stateOf = (p) => p.verification_status || (p.is_verified ? "approved" : "pending");
const BUCKET_TITLES = {
  rejected: "Needs attention",
  in_review: "In review",
  pending: "Requested - waiting for review",
  not_requested: "Not requested yet",
  approved: "Verified",
};

// The document set the workflow expects. `required` ones gate submission.
const DOC_TYPES = [
  { key: "ownership", label: "Property Ownership Document", required: true },
  { key: "address_proof", label: "Property Address Proof", required: true },
  { key: "identity", label: "Owner Identity Proof", required: false },
  { key: "tax_receipt", label: "Property Tax Receipt", required: false },
  { key: "other", label: "Additional Document", required: false },
];

const DOC_STATUS_LABEL = {
  uploaded: "Uploaded",
  received: "Received",
  in_review: "Verification in progress",
  verified: "Verified",
  needs_correction: "Needs correction",
};

/* -------------------------------------------------------------------------- */
/* Privacy Reminder — shown before any identity document upload               */
/* -------------------------------------------------------------------------- */

function PrivacyReminderModal({ open, onCancel, onContinue }) {
  if (!open) return null;
  return (
    <div className="ap-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="ap-modal" role="dialog" aria-modal="true" aria-label="Privacy Reminder">
        <h2><ShieldAlert size={18} style={{ verticalAlign: "-3px", marginRight: 6 }} />Privacy Reminder</h2>
        <p style={{ color: "var(--hm-text-muted)", margin: "0.5rem 0 0" }}>
          For your safety, please mask sensitive information that is not required before
          uploading an identity document. Do not upload an unmasked Aadhaar card or expose
          your full Aadhaar number unless legally required and specifically instructed
          through an authorized process.
        </p>
        <ul style={{ margin: "0.75rem 0 0", paddingLeft: "1.1rem", color: "var(--hm-text-muted)", fontSize: "var(--hm-fs-sm)", display: "grid", gap: "0.35rem" }}>
          <li>Do not upload your full Aadhaar number unnecessarily.</li>
          <li>Mask the first 8 digits where appropriate.</li>
          <li>Hide unrelated personal information.</li>
          <li>Upload only the required document.</li>
          <li>Do not upload passwords, bank details, or payment information.</li>
        </ul>
        <div className="ap-modal__actions">
          <button className="hm-btn hm-btn--ghost" onClick={onCancel}>Cancel</button>
          <button className="hm-btn" onClick={onContinue}>I Understand, Continue</button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Document row + uploader                                                    */
/* -------------------------------------------------------------------------- */

function DocumentManager({ propertyId, documents, canReview, onChanged, maskedAadhaar }) {
  const [busyType, setBusyType] = useState(null);
  const [err, setErr] = useState("");
  const [privacyOpenFor, setPrivacyOpenFor] = useState(null); // doc type awaiting confirmation
  const [aadhaar, setAadhaar] = useState("");
  const [savingAadhaar, setSavingAadhaar] = useState(false);
  const fileInputRefs = useRef({});

  const byType = useMemo(() => {
    const m = {};
    documents.forEach((d) => (m[d.doc_type] ||= []).push(d));
    return m;
  }, [documents]);

  const upload = async (docType, file) => {
    if (!file) return;
    setBusyType(docType);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("doc_type", docType);
      fd.append("file", file);
      await uploadPropertyDocument(propertyId, fd);
      await onChanged();
    } catch (e) {
      setErr(e?.message || "Upload failed. Use a PDF or image under 10 MB.");
    } finally {
      setBusyType(null);
    }
  };

  // Identity documents get a Privacy Reminder BEFORE the file picker opens.
  const requestUpload = (docType) => {
    if (docType === "identity") {
      setPrivacyOpenFor(docType);
      return;
    }
    fileInputRefs.current[docType]?.click();
  };

  const confirmPrivacyAndPickFile = () => {
    const docType = privacyOpenFor;
    setPrivacyOpenFor(null);
    fileInputRefs.current[docType]?.click();
  };

  const saveAadhaar = async () => {
    setSavingAadhaar(true);
    setErr("");
    try {
      await patchProperty(propertyId, { aadhaar_last4: aadhaar });
      setAadhaar("");
      await onChanged();
    } catch (e) {
      setErr(e?.message || "Couldn't save the Aadhaar reference.");
    } finally {
      setSavingAadhaar(false);
    }
  };

  const openDoc = async (doc) => {
    try {
      const url = await fetchAuthedBlobUrl(doc.download_url);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setErr("Couldn't open that document.");
    }
  };

  const review = async (doc, status) => {
    try {
      await reviewPropertyDocument(propertyId, doc.id, { status });
      await onChanged();
    } catch (e) {
      setErr(e?.message || "Couldn't update the document status.");
    }
  };

  return (
    <div className="vf-docs">
      {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}
      {DOC_TYPES.map((t) => {
        const uploaded = byType[t.key] || [];
        return (
          <div className="vf-doc" key={t.key}>
            <div className="vf-doc__head">
              <span className="vf-doc__name">
                <FileText size={15} /> {t.label}
                {t.required && <em className="vf-doc__req">Required</em>}
              </span>
              <button
                type="button"
                className="vf-doc__upload"
                disabled={busyType === t.key}
                onClick={() => requestUpload(t.key)}
              >
                <Upload size={14} />
                {busyType === t.key ? "Uploading…" : uploaded.length ? "Replace" : "Upload"}
              </button>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                hidden
                ref={(el) => { fileInputRefs.current[t.key] = el; }}
                onChange={(e) => {
                  upload(t.key, e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>

            {t.key === "identity" && (
              <div className="vf-aadhaar">
                <Lock size={13} />
                <span className="vf-aadhaar__label">
                  Aadhaar last 4 digits{maskedAadhaar ? `: ${maskedAadhaar}` : ""}
                </span>
                {!canReview && (
                  <>
                    <input
                      className="hm-input vf-aadhaar__input"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder="••••"
                      value={aadhaar}
                      onChange={(e) => setAadhaar(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      aria-label="Aadhaar last 4 digits"
                    />
                    <button
                      type="button"
                      className="hm-btn hm-btn--ghost vf-aadhaar__save"
                      disabled={savingAadhaar || aadhaar.length !== 4}
                      onClick={saveAadhaar}
                    >
                      {savingAadhaar ? "Saving…" : "Save"}
                    </button>
                    <p className="vf-aadhaar__help">
                      Enter only the last 4 digits of your Aadhaar. Do not enter your full Aadhaar number.
                    </p>
                  </>
                )}
              </div>
            )}

            {uploaded.length === 0 ? (
              <p className="vf-doc__empty">Not uploaded yet.</p>
            ) : (
              uploaded.map((doc) => (
                <div className="vf-doc__file" key={doc.id}>
                  <button className="vf-doc__link" onClick={() => openDoc(doc)}>
                    <Download size={13} /> {doc.original_name || "document"}
                  </button>
                  <StatusBadge status={doc.status} label={DOC_STATUS_LABEL[doc.status]} />
                  {doc.reviewer_note && (
                    <span className="vf-doc__note">Note: {doc.reviewer_note}</span>
                  )}
                  {canReview && (
                    <select
                      className="hm-select vf-doc__review"
                      value={doc.status}
                      onChange={(e) => review(doc, e.target.value)}
                      aria-label="Set document status"
                    >
                      {Object.entries(DOC_STATUS_LABEL).map(([v, l]) => (
                        <option key={v} value={v}>{l}</option>
                      ))}
                    </select>
                  )}
                </div>
              ))
            )}
          </div>
        );
      })}

      <PrivacyReminderModal
        open={privacyOpenFor !== null}
        onCancel={() => setPrivacyOpenFor(null)}
        onContinue={confirmPrivacyAndPickFile}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Expandable per-property panel                                             */
/* -------------------------------------------------------------------------- */

function VerificationPanel({ property, isAdmin, navigateTo, onAfterAction }) {
  const [detail, setDetail] = useState(null);
  const [status, setStatus] = useState("loading");
  const [err, setErr] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [dialog, setDialog] = useState(null); // { action, title, message, destructive, requireReason }
  const [reason, setReason] = useState("");
  const [acting, setActing] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setStatus("loading");
    setErr("");
    try {
      setDetail(await getPropertyVerification(property.id));
      setStatus("ready");
    } catch (e) {
      setErr(e?.message || "Unable to load verification details.");
      setStatus("error");
    }
  }, [property.id]);

  useEffect(() => {
    load();
  }, [load]);

  const refresh = async () => {
    await load();
    onAfterAction?.();
  };

  const state = detail?.verification_status || stateOf(property);
  const docs = detail?.documents || [];
  const hasRequired = DOC_TYPES.filter((t) => t.required).every((t) =>
    docs.some((d) => d.doc_type === t.key)
  );

  const resubmit = async () => {
    setSubmitting(true);
    setErr("");
    try {
      await submitPropertyForVerification(property.id);
      await refresh();
    } catch (e) {
      setErr(e?.message || "Couldn't resubmit. Upload the required documents first.");
    } finally {
      setSubmitting(false);
    }
  };

  const sendRequest = async () => {
    setRequesting(true);
    setErr("");
    try {
      await requestVerification(property.id);
      setConfirmRequest(false);
      setNotice("Verification requested. The legal team will review your documents.");
      await refresh();
    } catch (e) {
      setConfirmRequest(false);
      const docsMsg = e?.data?.errors?.documents || e?.data?.documents;
      setErr((Array.isArray(docsMsg) ? docsMsg[0] : docsMsg) || e?.message || "Verification couldn't be requested.");
    } finally {
      setRequesting(false);
    }
  };

  const runAction = async () => {
    if (!dialog) return;
    setActing(true);
    try {
      await verifyProperty(property.id, dialog.action, reason);
      setDialog(null);
      setReason("");
      await refresh();
    } catch (e) {
      setErr(e?.message || "The action could not be completed.");
    } finally {
      setActing(false);
    }
  };

  if (status === "loading") {
    return <div className="vf-panel"><CardSkeletonGrid count={1} /></div>;
  }
  if (status === "error") {
    return (
      <div className="vf-panel">
        <ErrorState message={err} onRetry={load} />
      </div>
    );
  }

  return (
    <div className="vf-panel">
      {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}
      {notice && <div className="hm-alert hm-alert--success" role="status">{notice}</div>}

      {state === "not_requested" && (
        <div className="vf-optin">
          <CircleSlash size={18} aria-hidden="true" />
          <div>
            <strong>Verification hasn't been requested for this listing.</strong>
            <p>
              It's optional and your listing is already live. To request it, upload the
              {" "}{DOC_TYPES.filter((t) => t.required).map((t) => t.label).join(" and ")} below, then
              confirm the request. The legal team only sees the listing after you request.
            </p>
          </div>
        </div>
      )}

      <div className="vf-panel__grid">
        <div>
          <h4 className="vf-panel__h">Verification timeline</h4>
          <VerificationTimeline steps={detail.timeline || []} />
        </div>
        <div>
          <h4 className="vf-panel__h">Documents</h4>
          <DocumentManager
            propertyId={property.id}
            documents={docs}
            canReview={isAdmin}
            onChanged={refresh}
            maskedAadhaar={detail?.masked_aadhaar}
          />
        </div>
      </div>

      {state === "rejected" && detail.rejection_reason && (
        <div className="hm-alert hm-alert--error vf-panel__reason">
          <strong>Verification could not be completed with the submitted information.</strong>
          <div>Legal team note: {detail.rejection_reason}</div>
          <span>Correct the documents above and resubmit.</span>
        </div>
      )}

      {/* Owner opt-in (only the owner, never on someone's behalf) */}
      {!isAdmin && property.is_owner !== false && state === "not_requested" && (
        <div className="vf-panel__actions">
          <button
            className="hm-btn"
            disabled={!hasRequired || requesting}
            onClick={() => setConfirmRequest(true)}
            title={hasRequired ? "" : "Upload the required documents first"}
          >
            <Send size={15} aria-hidden="true" /> Request verification
          </button>
          {!hasRequired && <span className="vf-panel__hint">Upload the required documents first.</span>}
        </div>
      )}

      {/* Owner actions */}
      {!isAdmin && (state === "rejected" || state === "pending") && (
        <div className="vf-panel__actions">
          <button
            className="hm-btn hm-btn--ghost"
            onClick={() => navigateTo("edit-property", property.id)}
          >
            <Pencil size={15} /> Edit property
          </button>
          <button
            className="hm-btn"
            disabled={submitting || !hasRequired}
            onClick={resubmit}
            title={hasRequired ? "" : "Upload the required documents first"}
          >
            {submitting ? "Submitting…" : "Submit for verification"}
          </button>
        </div>
      )}

      {/* Admin actions */}
      {isAdmin && (
        <div className="vf-panel__actions vf-panel__actions--admin">
          <button
            className="hm-btn hm-btn--ghost"
            disabled={state === "in_review"}
            onClick={() =>
              setDialog({ action: "start_review", title: "Start review?",
                message: "Move this property into active document review." })
            }
          >
            Start review
          </button>
          <button
            className="hm-btn hm-btn--ghost"
            onClick={() =>
              setDialog({ action: "documents_received", title: "Mark documents received?",
                message: "Flag every uploaded document as received." })
            }
          >
            Mark documents received
          </button>
          <button
            className="hm-btn hm-btn--ghost"
            onClick={() =>
              setDialog({ action: "request_correction", title: "Request a correction?",
                message: "Send the property back to the owner with a note.",
                requireReason: true })
            }
          >
            Request correction
          </button>
          <button
            className="hm-btn hm-btn--danger"
            onClick={() =>
              setDialog({ action: "reject", title: "Reject this property?",
                message: "The property stays private to the owner. A reason is required.",
                destructive: true, requireReason: true })
            }
          >
            Reject
          </button>
          <button
            className="hm-btn hm-btn--success"
            onClick={() =>
              setDialog({ action: "approve", title: "Complete legal verification?",
                message: "Marks the property \"Legally Verified\". It is already publicly listed in the Marketplace either way." })
            }
          >
            Complete Verification
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmRequest}
        title="Request Property Verification?"
        message={`"${property.title}" and its uploaded documents will go to HOMLYO's legal team for review. Your listing stays live while it's reviewed.`}
        confirmLabel="Request verification"
        busy={requesting}
        onConfirm={sendRequest}
        onClose={() => setConfirmRequest(false)}
      />

      <ConfirmDialog
        open={!!dialog}
        title={dialog?.title || ""}
        message={dialog?.message}
        destructive={dialog?.destructive}
        requireReason={dialog?.requireReason}
        reason={reason}
        onReasonChange={setReason}
        busy={acting}
        confirmLabel={dialog?.action === "approve" ? "Approve" : "Confirm"}
        onConfirm={runAction}
        onClose={() => {
          setDialog(null);
          setReason("");
        }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

function Verification({ navigateTo }) {
  const { user } = useAuth();
  const isAdmin = canReviewVerification(user);

  const [mode, setMode] = useState("mine"); // mine | queue (admin)
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  // Next Steps / My Properties open a specific listing via the nav payload.
  const [openId, setOpenId] = useState(() => {
    const id = Number(readNavPayload());
    return Number.isInteger(id) && id > 0 ? id : null;
  });

  const load = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      let rows;
      if (isAdmin && mode === "queue") {
        // Review queue (legal team): every listing awaiting a decision or an
        // owner correction, across all pages. The server orders it:
        // Verification-membership holders first, then in review, pending,
        // rejected, oldest first.
        rows = await apiGetAllPages("/api/properties/properties/?queue=verification");
      } else {
        rows = await apiGetAllPages("/api/properties/properties/?mine=1");
      }
      setItems(rows);
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "Unable to load verification status.");
      setStatus("error");
    }
  }, [isAdmin, mode]);

  useEffect(() => {
    load();
  }, [load]);

  const groups = useMemo(() => {
    const g = { rejected: [], in_review: [], pending: [], not_requested: [], approved: [] };
    items.forEach((p) => (g[stateOf(p)] ||= []).push(p));
    return g;
  }, [items]);

  const counts = {
    total: items.length,
    verified: groups.approved.length,
    review: groups.pending.length + groups.in_review.length,
    notRequested: groups.not_requested.length,
    rejected: groups.rejected.length,
  };

  const renderRow = (p) => {
    const open = openId === p.id;
    return (
      <div className={`vf-row${open ? " is-open" : ""}`} key={p.id}>
        <button
          className="vf-row__head"
          onClick={() => setOpenId(open ? null : p.id)}
          aria-expanded={open}
        >
          <span className="vf-row__title">
            {p.title}
            {isAdmin && p.owner?.name && (
              <em className="vf-row__owner">· {p.owner.name}</em>
            )}
            {p.priority_review && (
              <StatusBadge status="approved" label="Priority" />
            )}
          </span>
          <span className="vf-row__loc">
            {p.city ? `${p.city}, ${p.state}` : p.location || "—"}
          </span>
          <StatusBadge status={stateOf(p)} />
        </button>
        {open && (
          <VerificationPanel
            property={p}
            isAdmin={isAdmin}
            navigateTo={navigateTo}
            onAfterAction={load}
          />
        )}
      </div>
    );
  };

  const buckets =
    isAdmin && mode === "queue"
      ? ["rejected", "in_review", "pending"]
      : ["rejected", "in_review", "pending", "not_requested", "approved"];

  return (
    <AppShell active="verification" navigateTo={navigateTo} title="Property Verification">
      <PageHeader
        title="Property Verification"
        subtitle={
          isAdmin
            ? "Review submitted properties and their documents as the legal verification team. Only the backend applies a decision."
            : "Optional legal/document verification. Nothing starts until you request it, and it never affects your Marketplace listing."
        }
        actions={
          <>
            <button className="hm-btn hm-btn--ghost" onClick={load}>
              <RefreshCw size={15} /> Refresh
            </button>
            <button className="hm-btn" onClick={() => navigateTo("add-property")}>
              <Plus size={16} /> Add a property
            </button>
          </>
        }
      />

      {!isAdmin && (
        <div className="vf-audience" role="note">
          <div>
            <strong><BadgeCheck size={15} aria-hidden="true" /> Owners</strong>
            <span>Request verification for a property you own: upload the ownership and address documents and track each step here.</span>
          </div>
          <div>
            <strong><CheckCircle2 size={15} aria-hidden="true" /> Buyers</strong>
            <span>Approved listings show “Legally verified” to every buyer, so you can see which properties had their papers checked. Bought a home? Add it here and verify it as the new owner.</span>
          </div>
        </div>
      )}

      {isAdmin && (
        <div className="pr-tabs vf-modetabs" role="tablist">
          <button className={mode === "mine" ? "is-active" : ""} onClick={() => setMode("mine")}>
            My properties
          </button>
          <button className={mode === "queue" ? "is-active" : ""} onClick={() => setMode("queue")}>
            <ShieldQuestion size={14} style={{ verticalAlign: "-2px" }} /> Review queue
          </button>
        </div>
      )}

      {status === "ready" && (
        <div className="ap-grid ap-grid--stats" style={{ margin: "16px 0 24px" }}>
          <StatCard icon={BadgeCheck} tone="blue" value={mode === "queue" ? counts.total : counts.notRequested}
            label={mode === "queue" ? "Awaiting decision" : "Not requested"} />
          <StatCard icon={CheckCircle2} tone="green" value={counts.verified} label="Verified" />
          <StatCard icon={Clock3} tone="amber" value={counts.review} label="In review" />
          <StatCard icon={XCircle} tone="violet" value={counts.rejected} label="Rejected" />
        </div>
      )}

      {status === "loading" ? (
        <CardSkeletonGrid count={3} />
      ) : status === "error" ? (
        <ErrorState message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={BadgeCheck}
          title={mode === "queue" ? "The review queue is clear" : "No properties are under verification"}
          message={
            mode === "queue"
              ? "Every submitted property has been decided."
              : "Add a property first; you can then request verification for it."
          }
          action={
            mode !== "queue" && (
              <button className="hm-btn" onClick={() => navigateTo("add-property")}>
                <Plus size={16} /> Add a property
              </button>
            )
          }
        />
      ) : (
        buckets
          .filter((k) => groups[k].length)
          .map((k) => (
            <Card
              key={k}
              title={`${BUCKET_TITLES[k]} (${groups[k].length})`}
              action={<CardLink onClick={load}>Refresh</CardLink>}
              style={{ marginBottom: 20 }}
            >
              <div className="vf-rows">{groups[k].map(renderRow)}</div>
            </Card>
          ))
      )}
    </AppShell>
  );
}

export default Verification;
