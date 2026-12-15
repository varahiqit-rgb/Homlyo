// Shared by the password-reset screens (kept out of the component file so
// Vite fast refresh works).

export const PASSWORD_MIN_LENGTH = 10;

/** First readable message from an API error (field errors before detail). */
export function resetErrorMessage(err, fallback) {
  const fields = err?.data?.errors && typeof err.data.errors === "object" ? err.data.errors : null;
  const fieldMsg = fields
    ? Object.values(fields).flat().find((v) => typeof v === "string")
    : null;
  if (fieldMsg) return fieldMsg;
  if (err?.status === 429) return err?.message || "Too many attempts. Please wait a minute and try again.";
  return err?.message || fallback;
}
