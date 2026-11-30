import { ImageResponse } from "next/og";

export const alt = "Asesoría Fiscal Digital · Tus impuestos, bajo control";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OG() {
  const parts = [
    { w: 52, c: "#1f6f5c" },
    { w: 8, c: "#9aa59f" },
    { w: 10, c: "#3b5ba9" },
    { w: 12, c: "#c98a0b" },
    { w: 18, c: "#e4bd6a" },
  ];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#f6f7f5", padding: 72, color: "#14231f" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ display: "flex", flexWrap: "wrap", width: 56, height: 56, gap: 6 }}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} style={{ width: 25, height: 25, borderRadius: 7, background: i === 0 ? "#1f6f5c" : "transparent", border: i === 0 ? "none" : "4px solid #1f6f5c" }} />
            ))}
          </div>
          <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: -1.2 }}>asesoría fiscal digital</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div style={{ fontSize: 84, fontWeight: 800, letterSpacing: -3, lineHeight: 1 }}>Tus impuestos, bajo control.</div>
          <div style={{ fontSize: 32, color: "#3d4b47" }}>De cada factura, esto es tuyo. Esto, de Hacienda.</div>
        </div>
        <div style={{ display: "flex", height: 36, borderRadius: 8, overflow: "hidden" }}>
          {parts.map((p, i) => (
            <div key={i} style={{ width: `${p.w}%`, background: p.c }} />
          ))}
        </div>
      </div>
    ),
    size,
  );
}
