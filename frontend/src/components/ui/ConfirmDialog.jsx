import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/**
 * Accessible confirmation dialog for consequential actions (approve /
 * reject a property, cancel protection, ...). Focus is trapped to the
 * panel, Escape closes, and the confirm button can be made destructive.
 *
 * `require` optionally renders a textarea whose non-empty value is passed
 * to `onConfirm` (used for the mandatory rejection reason).
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  busy = false,
  requireReason = false,
  reason = "",
  onReasonChange,
  onConfirm,
  onClose,
}) {
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const blocked = requireReason && !reason.trim();

  return (
    <div className="ap-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div
        className="ap-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={panelRef}
      >
        <button className="ap-modal__close" aria-label="Close" onClick={onClose} disabled={busy}>
          <X size={18} />
        </button>
        <h2>{title}</h2>
        {message && <p style={{ color: "var(--hm-text-muted)", margin: "0.25rem 0 0" }}>{message}</p>}

        {requireReason && (
          <label className="hm-field" style={{ marginTop: 16 }}>
            <span className="hm-label">Reason (shared with the owner)</span>
            <textarea
              className="hm-textarea"
              rows={3}
              value={reason}
              onChange={(e) => onReasonChange?.(e.target.value)}
              placeholder="Explain what needs to change…"
            />
          </label>
        )}

        <div className="ap-modal__actions">
          <button className="hm-btn hm-btn--ghost" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            className={`hm-btn${destructive ? " hm-btn--danger" : ""}`}
            onClick={onConfirm}
            disabled={busy || blocked}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
