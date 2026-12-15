import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  ChevronDown,
  Clock3,
  Download,
  FileText,
  History,
  Info,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldQuestion,
  Upload,
  X,
} from "lucide-react";

import "./Verification.css";

import AppShell from "../../ui/AppShell";
import { PageHeader } from "../../ui/Card";
import VerificationChip from "../../ui/VerificationChip";
import { STATE_ICON } from "../../ui/verificationIcons";
import ConfirmDialog from "../../ui/ConfirmDialog";
import { CardSkeletonGrid, EmptyState, ErrorState } from "../../ui/States";

import { useAuth } from "../../../auth/AuthContext";
import { canReviewVerification } from "../../../utils/auth";
import { apiGetAllPages, fetchAuthedBlobUrl } from "../../../api/api";
import {
  getPropertyVerification,
  patchProperty,
  requestVerification,
  reviewPropertyDocument,
  submitPropertyForVerification,
  uploadPropertyDocument,
  verifyProperty,
} from "../../../api/propertyApi";
import { readNavPayload } from "../../../utils/storage";
import {
  DOC_STATUS,
  DOC_UPLOAD_RULES,
  REQUIRED_DOCS,
  docStatusLabel,
  documentChecklist,
  documentHistory,
  journeySteps,
  stateInfo,
  verificationState,
} from "../../../utils/verificationStatus";

const fmtDate = (v) => {
  if (!v) return "";
  try {
    return new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "";
  }
};

/* -------------------------------------------------------------------------- */
/* Privacy reminder - shown before any identity document upload              */
/* -------------------------------------------------------------------------- */

function PrivacyReminderModal({ open, onCancel, onContinue }) {
  if (!open) return null;
  return (
    <div className="ap-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="ap-modal" role="dialog" aria-modal="true" aria-label="Privacy reminder">
        <h2><ShieldAlert size={18} style={{ verticalAlign: "-3px", marginRight: 6 }} aria-hidden="true" />Privacy reminder</h2>
        <p style={{ color: "var(--hm-text-muted)", margin: "0.5rem 0 0" }}>
          For your safety, please mask sensitive information that is not required before
          uploading an identity document. Do not upload an unmasked Aadhaar card or expose
          your full Aadhaar number unless legally required and specifically instructed
          through an authorised process.
        </p>
        <ul className="vf-privacy-list">
          <li>Do not upload your full Aadhaar number unnecessarily.</li>
          <li>Mask the first 8 digits where appropriate.</li>
          <li>Hide unrelated personal information.</li>
          <li>Upload only the required document.</li>
          <li>Do not upload passwords, bank details or payment information.</li>
        </ul>
        <div className="ap-modal__actions">
          <button type="button" className="hm-btn hm-btn--ghost" onClick={onCancel}>Cancel</button>
          <button type="button" className="hm-btn" onClick={onContinue}>I understand, continue</button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Progress                                                                   */
/* -------------------------------------------------------------------------- */

const STEP_SR = {
  done: "done",
  current: "current step",
  attention: "needs your action",
  rejected: "not approved",
  todo: "not started",
};

/** Five-step journey (utils/verificationStatus journeySteps). */
function Journey({ steps }) {
  return (
    <ol className="vf-journey" aria-label="Verification steps">
      {steps.map((s, i) => (
        <li key={s.key} className={`vf-journey__step is-${s.state}`} aria-current={s.state === "current" ? "step" : undefined}>
          <span className="vf-journey__dot" aria-hidden="true">
            {s.state === "done" ? <Check size={14} strokeWidth={3} />
              : s.state === "rejected" ? <X size={14} strokeWidth={3} />
                : s.state === "attention" ? <AlertTriangle size={13} strokeWidth={2.5} />
                  : i + 1}
          </span>
          <span className="vf-journey__text">
            <span className="vf-journey__label">
              {s.label}
              <span className="hm-visually-hidden"> ({STEP_SR[s.state]})</span>
            </span>
            <span className="vf-journey__detail">{s.detail}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/* -------------------------------------------------------------------------- */
/* Documents: checklist, upload, reviewer controls                            */
/* -------------------------------------------------------------------------- */

function DocumentChecklist({ propertyId, documents, isReviewer, isOwner, locked, approved, onChanged, maskedAadhaar }) {
  const [busyType, setBusyType] = useState(null);
  const [err, setErr] = useState("");
  const [privacyOpenFor, setPrivacyOpenFor] = useState(null);
  const [aadhaar, setAadhaar] = useState("");
  const [savingAadhaar, setSavingAadhaar] = useState(false);
  const fileInputRefs = useRef({});
  // Once approved, an old "needs correction" mark is history, not a to-do.
  const list = useMemo(
    () => documentChecklist(documents).map((d) => (approved ? { ...d, needsCorrection: false } : d)),
    [documents, approved],
  );

  const upload = async (docType, file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setErr(`"${file.name}" is larger than 10 MB. ${DOC_UPLOAD_RULES}`);
      return;
    }
    setBusyType(docType);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("doc_type", docType);
      fd.append("file", file);
      await uploadPropertyDocument(propertyId, fd);
      await onChanged();
    } catch (e) {
      const field = e?.data?.errors?.file || e?.data?.file;
      setErr((Array.isArray(field) ? field[0] : field) || e?.message || `Upload failed. ${DOC_UPLOAD_RULES}`);
    } finally {
      setBusyType(null);
    }
  };

  const requestUpload = (docType) => {
    if (docType === "identity") {
      setPrivacyOpenFor(docType);
      return;
    }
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
      setErr(e?.message || "We couldn't save the Aadhaar reference.");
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
      setErr("We couldn't open that document.");
    }
  };

  const review = async (doc, status) => {
    try {
      await reviewPropertyDocument(propertyId, doc.id, { status });
      await onChanged();
    } catch (e) {
      setErr(e?.message || "We couldn't update the document status.");
    }
  };

  const requiredDone = list.filter((d) => d.required && !d.missing).length;

  return (
    <section className="vf-docs" aria-labelledby={`vf-docs-${propertyId}`}>
      <div className="vf-docs__head">
        <h4 id={`vf-docs-${propertyId}`} className="vf-panel__h">Documents</h4>
        <span className={`vf-docs__count${requiredDone === REQUIRED_DOCS.length ? " is-complete" : ""}`}>
          {requiredDone} of {REQUIRED_DOCS.length} required uploaded
        </span>
      </div>
      {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}

      <ul className="vf-doclist">
        {list.map((t) => (
          <li
            key={t.key}
            className={`vf-docitem${t.missing ? " is-missing" : ""}${t.needsCorrection ? " is-correction" : ""}${t.latest && !t.needsCorrection ? " is-uploaded" : ""}`}
          >
            <div className="vf-docitem__main">
              <span className="vf-docitem__icon" aria-hidden="true">
                {t.needsCorrection ? <AlertTriangle size={16} /> : t.latest ? <Check size={16} strokeWidth={3} /> : <FileText size={16} />}
              </span>
              <div className="vf-docitem__text">
                <span className="vf-docitem__name">
                  {t.label}
                  {t.required ? <em className="vf-tag vf-tag--req">Required</em> : <em className="vf-tag">Optional</em>}
                </span>
                <span className="vf-docitem__hint">{t.examples}</span>
                {t.missing && <span className="vf-docitem__flag">Missing: upload this to request verification.</span>}
                {t.needsCorrection && (
                  <span className="vf-docitem__flag vf-docitem__flag--warn">
                    Needs correction{t.latest?.reviewer_note ? `: ${t.latest.reviewer_note}` : "."} Upload a corrected file.
                  </span>
                )}
              </div>
              {isOwner && !locked && (
                <>
                  <button
                    type="button"
                    className={`hm-btn hm-btn--sm${t.missing || t.needsCorrection ? "" : " hm-btn--ghost"} vf-docitem__upload`}
                    disabled={busyType === t.key}
                    onClick={() => requestUpload(t.key)}
                  >
                    <Upload size={14} aria-hidden="true" />
                    {busyType === t.key ? "Uploading…" : t.needsCorrection ? "Upload corrected file" : t.latest ? "Upload a newer file" : "Upload"}
                    <span className="hm-visually-hidden"> {t.label}</span>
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
                </>
              )}
            </div>

            {t.key === "identity" && (isOwner || maskedAadhaar) && (
              <div className="vf-aadhaar">
                <Lock size={13} aria-hidden="true" />
                <span className="vf-aadhaar__label">
                  Aadhaar last 4 digits{maskedAadhaar ? `: ${maskedAadhaar}` : " (optional)"}
                </span>
                {isOwner && !isReviewer && (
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
                      className="hm-btn hm-btn--ghost hm-btn--sm"
                      disabled={savingAadhaar || aadhaar.length !== 4}
                      onClick={saveAadhaar}
                    >
                      {savingAadhaar ? "Saving…" : "Save"}
                    </button>
                    <p className="vf-aadhaar__help">
                      Enter only the last 4 digits of your Aadhaar. Never enter your full Aadhaar number.
                    </p>
                  </>
                )}
              </div>
            )}

            {t.files.length > 0 && (
              <ul className="vf-files">
                {t.files.map((doc) => (
                  <li key={doc.id} className="vf-file">
                    <button type="button" className="vf-file__link" onClick={() => openDoc(doc)}>
                      <Download size={13} aria-hidden="true" /> {doc.original_name || "Document"}
                    </button>
                    <span className={`vf-chip vf-chip--${DOC_STATUS[doc.status]?.tone || "neutral"}`}>
                      {docStatusLabel(doc.status)}
                    </span>
                    {doc.created_at && <span className="vf-file__date">Uploaded {fmtDate(doc.created_at)}</span>}
                    {isReviewer && (
                      <select
                        className="hm-select vf-file__review"
                        value={doc.status}
                        onChange={(e) => review(doc, e.target.value)}
                        aria-label={`Set status for ${doc.original_name || t.label}`}
                      >
                        {Object.entries(DOC_STATUS).map(([v, s]) => (
                          <option key={v} value={v}>{s.label}</option>
                        ))}
                      </select>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      <PrivacyReminderModal
        open={privacyOpenFor !== null}
        onCancel={() => setPrivacyOpenFor(null)}
        onContinue={() => {
          const docType = privacyOpenFor;
          setPrivacyOpenFor(null);
          fileInputRefs.current[docType]?.click();
        }}
      />
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Per-property panel                                                         */
/* -------------------------------------------------------------------------- */

const REVIEW_ACTIONS = [
  { action: "start_review", label: "Start review", done: "Review started. The owner has been notified.", allowed: ["pending"], title: "Start the review?",
    message: "Moves this property to “Under review” and tells the owner." },
  { action: "documents_received", label: "Mark documents received", done: "Documents marked as received.", allowed: ["pending", "in_review"],
    title: "Mark documents as received?", message: "Marks every newly uploaded document as received." },
  { action: "request_correction", label: "Request more information", done: "Sent back to the owner with your note.", allowed: ["pending", "in_review"],
    title: "Ask the owner for more information?", requireReason: true,
    message: "Sends the property back to the owner. Documents not yet accepted are marked “Needs correction”. The note is shown to the owner." },
  { action: "reject", label: "Reject", done: "Verification rejected. The owner can see the reason.", allowed: ["pending", "in_review", "approved"], destructive: true,
    title: "Reject this verification?", requireReason: true,
    message: "The owner sees the reason. The listing stays in the Property Marketplace either way." },
  { action: "approve", label: "Approve", done: "Approved. The listing now shows “Legally verified”.", allowed: ["pending", "in_review"], success: true,
    title: "Approve legal verification?",
    message: "Marks the property “Legally verified” for every buyer. Only approve after checking every document." },
];

// `notice`/`onNotice` live on the page: a decision moves the row to another
// group, which remounts this panel, and the confirmation must survive that.
function VerificationPanel({ property, isReviewer, navigateTo, onAfterAction, notice = "", onNotice = () => {} }) {
  const [detail, setDetail] = useState(null);
  const [status, setStatus] = useState("loading");
  const [err, setErr] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [reason, setReason] = useState("");
  const [acting, setActing] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const setNotice = onNotice;

  const load = useCallback(async () => {
    setErr("");
    try {
      setDetail(await getPropertyVerification(property.id));
      setStatus("ready");
    } catch (e) {
      setErr(e?.message || "We couldn't load the verification details.");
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

  if (status === "loading") return <div className="vf-panel"><CardSkeletonGrid count={1} /></div>;
  if (status === "error") return <div className="vf-panel"><ErrorState message={err} onRetry={load} /></div>;

  const docs = detail?.documents || [];
  const raw = detail?.verification_status || property.verification_status;
  const stateKey = verificationState({ verification_status: raw }, docs);
  const info = stateInfo(stateKey);
  const isOwner = property.is_owner !== false && !isReviewer;
  const hasRequired = REQUIRED_DOCS.every((t) => docs.some((d) => d.doc_type === t.key));
  // While a reviewer has it (or it's approved) the owner can't swap documents.
  const locked = stateKey === "in_review" || stateKey === "approved";
  const openCorrections = documentChecklist(docs).filter((d) => d.required && d.needsCorrection).length;
  const history = documentHistory(docs);
  if (detail?.verified_at && raw === "approved") {
    history.unshift({ at: detail.verified_at, text: "Verification approved", id: "approved" });
  }

  const resubmit = async () => {
    setSubmitting(true);
    setErr("");
    try {
      await submitPropertyForVerification(property.id);
      setNotice("Resubmitted. The legal team will review your documents again.");
      await refresh();
    } catch (e) {
      setErr(e?.message || "We couldn't resubmit. Upload the required documents first.");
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
      setNotice(dialog.done);
      setDialog(null);
      setReason("");
      await refresh();
    } catch (e) {
      setErr(e?.message || "The action could not be completed.");
    } finally {
      setActing(false);
    }
  };

  const StateIcon = STATE_ICON[stateKey] || Clock3;
  const ownerAction =
    isOwner && stateKey === "not_requested" ? (
      <button type="button" className="hm-btn" disabled={!hasRequired || requesting} onClick={() => setConfirmRequest(true)}>
        <Send size={15} aria-hidden="true" /> Request verification
      </button>
    ) : isOwner && (stateKey === "needs_info" || stateKey === "rejected") ? (
      <button type="button" className="hm-btn" disabled={submitting || !hasRequired} onClick={resubmit}>
        <RefreshCw size={15} aria-hidden="true" /> {submitting ? "Resubmitting…" : "Resubmit for review"}
      </button>
    ) : null;

  return (
    <div className="vf-panel">
      {notice && <div className="hm-alert hm-alert--success" role="status">{notice}</div>}
      {err && <div className="hm-alert hm-alert--error" role="alert">{err}</div>}

      <section className={`vf-status vf-status--${info.tone}`} aria-label="Verification status">
        <span className="vf-status__icon" aria-hidden="true"><StateIcon size={22} /></span>
        <div className="vf-status__body">
          <div className="vf-status__top">
            <h3 className="vf-status__title">{info.label}</h3>
            {raw === "approved" && detail?.verified_at && (
              <span className="vf-status__date">Verified on {fmtDate(detail.verified_at)}</span>
            )}
          </div>
          <p className="vf-status__summary">{(isReviewer && info.reviewerSummary) || info.summary}</p>
          {(stateKey === "needs_info" || stateKey === "rejected") && detail?.rejection_reason && (
            <div className="vf-status__reason">
              <strong>{stateKey === "needs_info" ? "Note from the legal team" : "Reason from the legal team"}</strong>
              <p>{detail.rejection_reason}</p>
            </div>
          )}
          <div className="vf-status__next">
            <span className="vf-status__nextlabel">{isReviewer ? "Reviewer's next step" : "What to do next"}</span>
            <p>{isReviewer ? info.reviewerNext : info.next}</p>
          </div>
          {ownerAction && (
            <div className="vf-actions">
              {ownerAction}
              {isOwner && (stateKey === "needs_info" || stateKey === "rejected") && (
                <button type="button" className="hm-btn hm-btn--ghost" onClick={() => navigateTo("edit-property", property.id)}>
                  <Pencil size={15} aria-hidden="true" /> Edit listing details
                </button>
              )}
              {stateKey === "not_requested" && !hasRequired && (
                <span className="vf-actions__hint">Upload both required documents to request verification.</span>
              )}
              {(stateKey === "needs_info" || stateKey === "rejected") && (
                <span className="vf-actions__hint">Uploading a corrected document also sends it back to the review queue.</span>
              )}
            </div>
          )}
        </div>
      </section>

      <Journey steps={journeySteps(stateKey, docs, detail?.timeline || [])} />

      <div className="vf-layout">
        <DocumentChecklist
          propertyId={property.id}
          documents={docs}
          isReviewer={isReviewer}
          isOwner={isOwner}
          locked={locked && !isReviewer}
          approved={raw === "approved"}
          onChanged={refresh}
          maskedAadhaar={detail?.masked_aadhaar}
        />

        <aside className="vf-aside" aria-label="About your documents">
          <div className="vf-aside__card">
            <h4 className="vf-panel__h"><Lock size={15} aria-hidden="true" /> Private by design</h4>
            <p>
              Only {isReviewer ? "the owner" : "you"} and HOMLYO&apos;s legal team can open these documents. They are
              never shown on the listing, and buyers only ever see the “Legally verified” badge after approval.
            </p>
          </div>
          <div className="vf-aside__card">
            <h4 className="vf-panel__h"><Info size={15} aria-hidden="true" /> Upload tips</h4>
            <ul className="vf-aside__list">
              <li>{DOC_UPLOAD_RULES}</li>
              <li>Make sure every page is readable and the owner&apos;s name is visible.</li>
              <li>Mask the first 8 digits of an Aadhaar card.</li>
            </ul>
          </div>
          {history.length > 0 && (
            <details className="vf-aside__card vf-history">
              <summary>
                <History size={15} aria-hidden="true" /> Document history ({history.length})
                <ChevronDown size={15} aria-hidden="true" className="vf-history__chev" />
              </summary>
              <ol>
                {history.map((h) => (
                  <li key={h.id}><time dateTime={h.at}>{fmtDate(h.at)}</time> {h.text}</li>
                ))}
              </ol>
            </details>
          )}
        </aside>
      </div>

      {isReviewer && (
        <section className="vf-review" aria-label="Reviewer decision">
          <h4 className="vf-panel__h">Reviewer decision</h4>
          <p className="vf-review__hint">
            Only the legal team sees these controls. Every decision is recorded, and the owner is notified.
          </p>
          {openCorrections > 0 && raw !== "approved" && (
            <p className="hm-alert hm-alert--warning vf-review__warn" role="note">
              <AlertTriangle size={15} aria-hidden="true" />{" "}
              {openCorrections === 1
                ? "1 required document is still marked “Needs correction”."
                : `${openCorrections} required documents are still marked “Needs correction”.`}{" "}
              Check the latest uploads before you approve.
            </p>
          )}
          <div className="vf-actions vf-actions--review">
            {REVIEW_ACTIONS.map((a) => (
              <button
                key={a.action}
                type="button"
                className={`hm-btn hm-btn--sm${a.destructive ? " hm-btn--danger" : a.success ? " hm-btn--success" : " hm-btn--ghost"}`}
                disabled={!a.allowed.includes(raw)}
                onClick={() => setDialog(a)}
              >
                {a.label}
              </button>
            ))}
          </div>
        </section>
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
        confirmLabel={dialog?.label || "Confirm"}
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

const GROUPS = [
  { key: "attention", title: "Needs your attention", states: ["needs_info", "rejected"] },
  { key: "progress", title: "In progress", states: ["pending", "in_review"] },
  { key: "not_requested", title: "Not requested", states: ["not_requested"] },
  { key: "approved", title: "Approved", states: ["approved"] },
];
const QUEUE_GROUPS = [
  { key: "in_review", title: "Under review", states: ["in_review"] },
  { key: "pending", title: "Submitted, waiting for a reviewer", states: ["pending"] },
  { key: "owner", title: "Waiting for the owner", states: ["needs_info", "rejected"] },
];

function Verification({ navigateTo }) {
  const { user } = useAuth();
  const isReviewer = canReviewVerification(user);

  const [mode, setMode] = useState("mine");
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [notices, setNotices] = useState({});
  const [openId, setOpenId] = useState(() => {
    const id = Number(readNavPayload());
    return Number.isInteger(id) && id > 0 ? id : null;
  });

  const load = useCallback(async () => {
    setStatus((s) => (s === "ready" ? s : "loading"));
    setError("");
    try {
      const rows = isReviewer && mode === "queue"
        ? await apiGetAllPages("/api/properties/properties/?queue=verification")
        : await apiGetAllPages("/api/properties/properties/?mine=1");
      setItems(rows);
      setStatus("ready");
    } catch (err) {
      setError(err?.message || "We couldn't load your verification status.");
      setStatus("error");
    }
  }, [isReviewer, mode]);

  useEffect(() => {
    load();
  }, [load]);

  const queue = isReviewer && mode === "queue";
  const groups = queue ? QUEUE_GROUPS : GROUPS;
  const byState = useMemo(() => {
    const m = {};
    items.forEach((p) => (m[verificationState(p)] ||= []).push(p));
    return m;
  }, [items]);
  const count = (states) => states.reduce((n, s) => n + (byState[s]?.length || 0), 0);

  const renderRow = (p) => {
    const open = openId === p.id;
    const key = verificationState(p);
    return (
      <li className={`vf-row${open ? " is-open" : ""}`} key={p.id} data-property-id={p.id}>
        <button type="button" className="vf-row__head" onClick={() => setOpenId(open ? null : p.id)} aria-expanded={open}>
          <span className="vf-row__title">
            {p.title}
            {queue && p.owner?.name && <em className="vf-row__owner">Owner: {p.owner.name}</em>}
            {p.priority_review && <em className="vf-tag vf-tag--req">Priority</em>}
          </span>
          <span className="vf-row__loc">{p.city ? `${p.city}, ${p.state}` : p.location || "—"}</span>
          <VerificationChip stateKey={key} />
          <ChevronDown size={18} aria-hidden="true" className="vf-row__chev" />
        </button>
        {open && (
          <VerificationPanel
            property={p}
            isReviewer={isReviewer}
            navigateTo={navigateTo}
            onAfterAction={load}
            notice={notices[p.id]}
            onNotice={(text) => setNotices((n) => ({ ...n, [p.id]: text }))}
          />
        )}
      </li>
    );
  };

  return (
    <AppShell active="verification" navigateTo={navigateTo} title="Property Verification">
      <PageHeader
        title="Property Verification"
        subtitle={
          queue
            ? "Review owners' documents and record a decision. Only the backend applies a decision; every step is recorded."
            : "An optional legal check of your property documents. Nothing starts until you request it, and your listing stays live either way."
        }
        actions={
          <>
            <button type="button" className="hm-btn hm-btn--ghost" onClick={load}>
              <RefreshCw size={15} aria-hidden="true" /> Refresh
            </button>
            {!queue && (
              <button type="button" className="hm-btn" onClick={() => navigateTo("add-property")}>
                <Plus size={16} aria-hidden="true" /> List a property
              </button>
            )}
          </>
        }
      />

      {isReviewer && (
        <div className="pr-tabs vf-modetabs" role="tablist" aria-label="Verification view">
          <button type="button" role="tab" aria-selected={mode === "mine"} className={mode === "mine" ? "is-active" : ""} onClick={() => setMode("mine")}>
            My properties
          </button>
          <button type="button" role="tab" aria-selected={mode === "queue"} className={mode === "queue" ? "is-active" : ""} onClick={() => setMode("queue")}>
            <ShieldQuestion size={14} style={{ verticalAlign: "-2px" }} aria-hidden="true" /> Review queue
          </button>
        </div>
      )}

      {!queue && (
        <ol className="vf-howto" aria-label="How verification works">
          <li><strong><span className="vf-howto__n">1</span> Upload documents</strong><span>Proof of ownership and address proof (both required).</span></li>
          <li><strong><span className="vf-howto__n">2</span> Request verification</strong><span>Confirm the request. Your listing stays live.</span></li>
          <li><strong><span className="vf-howto__n">3</span> Documents received</strong><span>HOMLYO&apos;s legal team confirms your uploads.</span></li>
          <li><strong><span className="vf-howto__n">4</span> Legal review</strong><span>A reviewer checks each document and may ask for more.</span></li>
          <li><strong><span className="vf-howto__n">5</span> Decision</strong><span>Approved listings show “Legally verified” to every buyer.</span></li>
        </ol>
      )}

      {status === "ready" && items.length > 0 && (
        <ul className="vf-summary" aria-label="Summary">
          {groups.map((g) => (
            <li key={g.key} className={`vf-summary__item vf-summary__item--${g.key}`}>
              <span className="vf-summary__n">{count(g.states)}</span>
              <span className="vf-summary__l">{g.title}</span>
            </li>
          ))}
        </ul>
      )}

      {status === "loading" ? (
        <CardSkeletonGrid count={3} />
      ) : status === "error" ? (
        <ErrorState message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={BadgeCheck}
          title={queue ? "The review queue is clear" : "You haven't listed a property yet"}
          message={queue ? "Every submitted property has a decision." : "List a property first; you can then request verification for it."}
          action={!queue && (
            <button type="button" className="hm-btn" onClick={() => navigateTo("add-property")}>
              <Plus size={16} aria-hidden="true" /> List a property
            </button>
          )}
        />
      ) : (
        groups
          .filter((g) => count(g.states))
          .map((g) => (
            <section key={g.key} className="vf-group" aria-labelledby={`vf-g-${g.key}`}>
              <h2 id={`vf-g-${g.key}`} className="vf-group__h">{g.title} ({count(g.states)})</h2>
              <ul className="vf-rows">{g.states.flatMap((s) => byState[s] || []).map(renderRow)}</ul>
            </section>
          ))
      )}
    </AppShell>
  );
}

export default Verification;
