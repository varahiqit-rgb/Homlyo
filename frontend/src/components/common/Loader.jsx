// ============================================================
// HOMLYO - lightweight full-screen loader
// ============================================================

export default function Loader({ label = "Loading..." }) {
  return (
    <div
      style={{
        minHeight: "60vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "14px",
        color: "#475569",
        fontFamily:
          "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: "38px",
          height: "38px",
          borderRadius: "50%",
          border: "3px solid #e2e8f0",
          borderTopColor: "#2563eb",
          animation: "homlyo-spin 0.8s linear infinite",
        }}
      />
      <span>{label}</span>
      <style>{"@keyframes homlyo-spin{to{transform:rotate(360deg)}}"}</style>
    </div>
  );
}
