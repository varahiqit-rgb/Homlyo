import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/**
 * Shared login-gating prompt, used with the `useRequireAuth` hook.
 * Reuses the app's existing modal styling (`ap-modal*`) for visual
 * consistency with ConfirmDialog.
 */
export default function LoginRequiredModal({
  open,
  onClose,
  onLogin,
  onRegister,
  title = "Sign In Required",
  message = "Sign in to view complete property details and contact the owner.",
}) {
  const panelRef = useRef(null);
  // Latest onClose without re-running the open/close effect (which moves
  // focus) every time the parent passes a new function.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;
    // Return focus to whatever opened the dialog once it closes.
    const opener = document.activeElement;
    const onKey = (e) => {
      if (e.key === "Escape") {
        onCloseRef.current?.();
        return;
      }
      // Keep Tab / Shift+Tab inside the dialog while it is open.
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = panelRef.current.querySelectorAll("button:not(:disabled), [href]");
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener && typeof opener.focus === "function" && document.contains(opener)) {
        opener.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="ap-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="ap-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={panelRef}
      >
        <button className="ap-modal__close" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
        <h2>{title}</h2>
        <p style={{ color: "var(--hm-text-muted)", margin: "0.25rem 0 0" }}>{message}</p>

        <div className="ap-modal__actions" style={{ flexWrap: "wrap" }}>
          <button className="hm-btn hm-btn--ghost" onClick={onClose}>
            Continue Browsing
          </button>
          <button className="hm-btn hm-btn--ghost" onClick={onRegister}>
            Create Account
          </button>
          <button className="hm-btn" onClick={onLogin}>
            Sign In
          </button>
        </div>
      </div>
    </div>
  );
}
