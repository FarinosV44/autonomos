import { ImageResponse } from "next/og";

const SIZES: Record<string, { size: number; maskable: boolean; bg?: string }> = {
  "192": { size: 192, maskable: false },
  "512": { size: 512, maskable: false },
  "180": { size: 180, maskable: false },
  "maskable-512": { size: 512, maskable: true },
  // Cabecera de los correos (src/server/email/layout.ts): PNG (Gmail y Outlook no pintan SVG), fondo blanco, se ve a 40 px.
  "email-96": { size: 96, maskable: false, bg: "#ffffff" },
};

export function generateStaticParams() {
  return Object.keys(SIZES).map((size) => ({ size }));
}

/** Iconos PNG de la PWA dibujados a partir del símbolo de la marca. */
export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const cfg = SIZES[(await params).size];
  if (!cfg) return new Response("Not found", { status: 404 });
  const s = cfg.size;
  const w = s * (cfg.maskable ? 0.56 : 0.72);
  const h = w * (180 / 247);
  return new ImageResponse(
    (
      <div style={{ width: s, height: s, display: "flex", alignItems: "center", justifyContent: "center", background: cfg.bg ?? "#f6f7f5" }}>
        <svg width={w} height={h} viewBox="0 0 247 180">
          <polygon fill="#0c1c3d" points="95,0 244,0 212.2,56 119.2,56 59,162 3,162" />
          <polygon fill="#1f6f5c" points="121.7,78 197.7,78 175,118 99,118" />
          <polygon fill="#1f6f5c" points="88.8,136 143.8,136 119.9,178 64.9,178" />
        </svg>
      </div>
    ),
    { width: s, height: s },
  );
}
