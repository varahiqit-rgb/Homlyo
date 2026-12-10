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
        color: "#5b6478",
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
          border: "3px solid #e3e7ef",
          borderTopColor: "#0e6b50",
          animation: "homlyo-spin 0.8s linear infinite",
        }}
      />
      <span>{label}</span>
    </div>
  );
}
