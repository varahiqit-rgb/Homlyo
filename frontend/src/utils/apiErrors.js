// ============================================================
// HOMLYO - API error helpers
//
// The backend's exception handler (config/exceptions.py) returns
//   { detail: "first message", errors: { field: ["msg", ...] } }
// for validation errors. Older endpoints may still return a flat
//   { field: ["msg"] }
// body. These helpers read either shape.
// ============================================================

const firstString = (value) => {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const msg = firstString(item);
      if (msg) return msg;
    }
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) {
      const msg = firstString(item);
      if (msg) return msg;
    }
  }
  return "";
};

/** Map of field name -> first error message for that field. */
export const fieldErrorsFrom = (err) => {
  const data = err?.data;
  if (!data || typeof data !== "object") return {};
  const source =
    data.errors && typeof data.errors === "object" && !Array.isArray(data.errors)
      ? data.errors
      : data;
  const out = {};
  Object.entries(source).forEach(([field, value]) => {
    if (["detail", "message", "error", "code", "retry_after"].includes(field)) return;
    const msg = firstString(value);
    if (msg) out[field] = msg;
  });
  return out;
};

/** Best single human-readable message for an API error. */
export const errorMessageFrom = (err, fallback = "Something went wrong. Please try again.") =>
  Object.values(fieldErrorsFrom(err))[0] || err?.message || fallback;
