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
  title = "Sign in required",
  message = "Sign in to view complete property details and contact the owner.",
}) {
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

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
            Login
          </button>
        </div>
      </div>
    </div>
  );
}
