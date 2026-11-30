import { ImageResponse } from "next/og";

const SIZES: Record<string, { size: number; maskable: boolean }> = {
  "192": { size: 192, maskable: false },
  "512": { size: 512, maskable: false },
  "180": { size: 180, maskable: false },
  "maskable-512": { size: 512, maskable: true },
};

export function generateStaticParams() {
  return Object.keys(SIZES).map((size) => ({ size }));
}

/** Iconos PNG de la PWA dibujados a partir del isotipo (cuatro trimestres, el primero relleno). */
export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const cfg = SIZES[(await params).size];
  if (!cfg) return new Response("Not found", { status: 404 });
  const s = cfg.size;
  const pad = cfg.maskable ? s * 0.22 : s * 0.16;
  const gap = s * 0.06;
  const cell = (s - pad * 2 - gap) / 2;
  const stroke = Math.max(2, s * 0.045);
  const cells = [0, 1, 2, 3].map((i) => ({ x: pad + (i % 2) * (cell + gap), y: pad + Math.floor(i / 2) * (cell + gap), filled: i === 0 }));
  return new ImageResponse(
    (
      <div style={{ width: s, height: s, display: "flex", position: "relative", background: "#f6f7f5" }}>
        {cells.map((c, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: c.x,
              top: c.y,
              width: cell,
              height: cell,
              borderRadius: cell * 0.26,
              background: c.filled ? "#1f6f5c" : "transparent",
              border: c.filled ? "none" : `${stroke}px solid #1f6f5c`,
            }}
          />
        ))}
      </div>
    ),
    { width: s, height: s },
  );
}
