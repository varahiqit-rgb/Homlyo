import LoginRequiredModal from "../components/common/LoginRequiredModal";
import useRequireAuth from "../hooks/useRequireAuth";

/**
 * [requireAuth, modal]: run an action when signed in, otherwise show the
 * sign-in prompt and return to `targetPage` (+ payload) after signing in.
 */
export default function useGate(navigateTo, { title, message } = {}) {
  const gate = useRequireAuth(navigateTo);
  const modal = (
    <LoginRequiredModal
      open={gate.isModalOpen}
      onClose={gate.closeModal}
      onLogin={gate.continueToLogin}
      onRegister={gate.continueToRegister}
      title={title || "Sign in to continue"}
      message={message || "Sign in or create a free HOMLYO account to continue. You’ll come straight back here."}
    />
  );
  return [gate.requireAuth, modal];
}
