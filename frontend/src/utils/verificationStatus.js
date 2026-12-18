// ============================================================
// Property Verification - what the owner (and reviewer) sees for each real
// backend state. Display only: the backend owns every transition.
//
// Backend Property.verification_status      -> shown as
//   not_requested                             -> Not requested
//   pending                                   -> Submitted
//   in_review                                 -> Under review
//   rejected + a document "needs_correction"  -> Additional information required
//       (the legal team's "request correction" action marks the documents)
//   rejected (no document marked)             -> Rejected
//   approved                                  -> Approved
//
// Per-document PropertyDocument.status: uploaded | received | in_review |
// verified | needs_correction.
// ============================================================

export const VERIFICATION_DOCS = Object.freeze([
  {
    key: "ownership",
    label: "Proof of ownership",
    required: true,
    examples: "Registered sale deed, gift or partition deed, or allotment letter in the owner's name.",
  },
  {
    key: "address_proof",
    label: "Property address proof",
    required: true,
    examples: "Latest electricity or water bill, or a municipal document showing the property's address.",
  },
  {
    key: "identity",
    label: "Owner identity proof",
    required: false,
    examples: "PAN card, passport or a masked Aadhaar (first 8 digits hidden).",
  },
  {
    key: "tax_receipt",
    label: "Property tax receipt",
    required: false,
    examples: "The most recent property tax receipt.",
  },
  {
    key: "other",
    label: "Additional document",
    required: false,
    examples: "Anything the legal team asked for, such as an encumbrance certificate.",
  },
]);

export const REQUIRED_DOCS = VERIFICATION_DOCS.filter((d) => d.required);

export const DOC_UPLOAD_RULES = "PDF, JPG, PNG or WEBP, up to 10 MB per file.";

export const DOC_STATUS = Object.freeze({
  uploaded: { label: "Uploaded", tone: "neutral" },
  received: { label: "Received", tone: "info" },
  in_review: { label: "Being checked", tone: "info" },
  verified: { label: "Accepted", tone: "success" },
  needs_correction: { label: "Needs correction", tone: "warning" },
});

export const docStatusLabel = (s) => DOC_STATUS[s]?.label || "Uploaded";

/** The display state key for a property (+ its documents, when loaded). */
export function verificationState(property, documents) {
  // Verification is opt-in: no status means it was never requested.
  const raw = property?.verification_status || (property?.is_verified ? "approved" : "not_requested");
  if (raw !== "rejected") return raw;
  const docs = documents || property?.documents || [];
  const summary = property?.document_summary;
  const marked = Boolean(property?.verification_needs_info)
    || docs.some((d) => d.status === "needs_correction") || Number(summary?.needs_correction) > 0;
  return marked ? "needs_info" : "rejected";
}

/**
 * Owner-facing copy for each state. `next` is the owner's next step;
 * `reviewerNext` the legal team's.
 */
export const VERIFICATION_STATES = Object.freeze({
  not_requested: {
    label: "Not requested",
    tone: "neutral",
    summary: "Verification is optional. Your listing is already live in the Property Marketplace.",
    reviewerSummary: "The owner has not requested verification. The listing is live without a verified badge.",
    next: "Upload the two required documents, then request verification.",
    reviewerNext: "Nothing to review until the owner requests verification.",
  },
  pending: {
    label: "Submitted",
    tone: "info",
    summary: "Your request and documents are with HOMLYO's legal team, waiting for a reviewer.",
    reviewerSummary: "The owner requested verification. No reviewer has started yet.",
    next: "Nothing to do right now. We'll notify you when the review starts or if anything is needed.",
    reviewerNext: "Start the review, or mark the documents as received.",
  },
  in_review: {
    label: "Under review",
    tone: "info",
    summary: "A legal reviewer is checking your documents.",
    reviewerSummary: "This request is under legal review.",
    next: "Nothing to do right now. We'll notify you of the outcome.",
    reviewerNext: "Check each document, then approve, request a correction or reject.",
  },
  needs_info: {
    label: "Additional information required",
    tone: "warning",
    summary: "The legal team needs corrected or additional documents before they can finish.",
    next: "Read the note, upload a corrected file for each document marked “Needs correction”, then resubmit.",
    reviewerNext: "Waiting for the owner to upload corrected documents.",
  },
  rejected: {
    label: "Rejected",
    tone: "danger",
    summary: "The legal team could not verify this property with the documents provided.",
    next: "Read the reason. If you can fix it, upload new documents and resubmit for review.",
    reviewerNext: "Waiting for the owner. A new upload or resubmission puts it back in the queue.",
  },
  approved: {
    label: "Approved",
    tone: "success",
    summary: "The legal team has verified this property. Buyers see the “Legally verified” badge.",
    next: "Nothing to do. Editing the listing's details sends it back for re-verification.",
    reviewerNext: "Verified. You can still reject it if a problem comes to light.",
  },
});

export const stateInfo = (key) => VERIFICATION_STATES[key] || VERIFICATION_STATES.pending;

/**
 * The five-step verification journey, derived only from real server state:
 *   1 Upload documents   - both required documents are on file
 *   2 Request sent       - verification_status left "not_requested"
 *   3 Documents received - the legal team marked the uploads received
 *                          (server timeline step "documents_received")
 *   4 Legal review       - "in_review"; flagged when more information is needed
 *   5 Decision           - "approved" or "rejected"
 * Each step: { key, label, detail, state } with state one of
 * done | current | attention | rejected | todo. A step is only "done" when
 * the backend says so - nothing is completed on the client's say-so.
 */
export function journeySteps(stateKey, documents = [], timeline = []) {
  const haveRequired = REQUIRED_DOCS.every((d) => documents.some((x) => x.doc_type === d.key));
  const requested = stateKey !== "not_requested";
  const decided = stateKey === "approved" || stateKey === "rejected";
  const serverReceived = (timeline.find((t) => t.key === "documents_received") || {}).state === "completed";
  const received = serverReceived || ["in_review", "needs_info", "approved", "rejected"].includes(stateKey);
  const reviewed = decided || stateKey === "needs_info";

  const steps = [
    {
      key: "upload",
      label: "Upload documents",
      detail: haveRequired || decided ? "Proof of ownership and address proof are on file." : "Add proof of ownership and address proof.",
      state: haveRequired || decided ? "done" : "current",
    },
    {
      key: "request",
      label: "Request verification",
      detail: requested ? "Your request is with HOMLYO's legal team." : "Confirm the request when your documents are ready.",
      state: requested ? "done" : haveRequired ? "current" : "todo",
    },
    {
      key: "received",
      label: "Documents received",
      detail: received ? "The legal team has your documents." : "The legal team confirms your uploads.",
      state: received ? "done" : stateKey === "pending" ? "current" : "todo",
    },
    {
      key: "review",
      label: stateKey === "needs_info" ? "More information needed" : "Legal review",
      detail:
        stateKey === "needs_info"
          ? "Upload the corrected documents to continue."
          : reviewed
            ? "The review is finished."
            : "A reviewer checks each document.",
      state: stateKey === "needs_info" ? "attention" : reviewed ? "done" : stateKey === "in_review" ? "current" : "todo",
    },
    {
      key: "decision",
      label: stateKey === "approved" ? "Approved" : stateKey === "rejected" ? "Not approved" : "Decision",
      detail:
        stateKey === "approved"
          ? "Buyers see the “Legally verified” badge."
          : stateKey === "rejected"
            ? "See the reason above. You can upload new documents."
            : "Approved listings show “Legally verified”.",
      state: stateKey === "approved" ? "done" : stateKey === "rejected" ? "rejected" : "todo",
    },
  ];
  return steps;
}

/** Required-document checklist with missing / needs-correction flags. */
export function documentChecklist(documents = []) {
  return VERIFICATION_DOCS.map((t) => {
    const files = documents
      .filter((d) => d.doc_type === t.key)
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    const latest = files[0] || null;
    const needsCorrection = Boolean(latest && latest.status === "needs_correction");
    return {
      ...t,
      files,
      latest,
      missing: t.required && files.length === 0,
      needsCorrection,
    };
  });
}

/** Chronological document activity (uploads and reviews), newest first. */
export function documentHistory(documents = []) {
  const label = (k) => VERIFICATION_DOCS.find((t) => t.key === k)?.label || "Document";
  const events = [];
  for (const d of documents) {
    if (d.created_at) events.push({ at: d.created_at, text: `${label(d.doc_type)} uploaded`, id: `u${d.id}` });
    if (d.reviewed_at) {
      events.push({
        at: d.reviewed_at,
        text: `${label(d.doc_type)} reviewed: ${docStatusLabel(d.status).toLowerCase()}`,
        id: `r${d.id}`,
      });
    }
  }
  return events.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
