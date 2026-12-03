import { ImageResponse } from "next/og";
import { BLOG, BLOG_CATEGORIES } from "@/content/blog";
import { GUIDES } from "@/content/guides";
import { formatDate } from "@/lib/format";
import { OG_SIZE, type OgKind, ogFileName, ogSlugFromFile } from "@/lib/og-image";

/** Una imagen por entrada del blog y por guía, generada en la compilación (sin servicios externos). */
export const dynamic = "force-static";
export const dynamicParams = false;

type Card = { kicker: string; title: string; note: string };

function cardFor(kind: string, slug: string): Card | null {
  if (kind === "blog") {
    const p = BLOG.find((x) => x.slug === slug);
    return p ? { kicker: `Blog · ${BLOG_CATEGORIES[p.category].label}`, title: p.h1, note: `Revisado el ${formatDate(p.reviewedAt)}` } : null;
  }
  if (kind === "guia") {
    const g = GUIDES.find((x) => x.slug === slug);
    return g ? { kicker: `Guía para autónomos`, title: g.h1, note: `Actualizada el ${formatDate(g.updatedAt)}` } : null;
  }
  return null;
}

export function generateStaticParams() {
  return [...BLOG.map((p) => ({ kind: "blog" satisfies OgKind, file: ogFileName(p.slug) })), ...GUIDES.map((g) => ({ kind: "guia" satisfies OgKind, file: ogFileName(g.slug) }))];
}

export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; file: string }> }) {
  const { kind, file } = await params;
  const card = cardFor(kind, ogSlugFromFile(file));
  if (!card) return new Response("Not found", { status: 404 });
  const title = card.title.length > 118 ? `${card.title.slice(0, 115).trimEnd()}…` : card.title;
  const fontSize = title.length > 90 ? 54 : title.length > 60 ? 62 : 72;
  const parts = [
    { w: 52, c: "#1f6f5c" },
    { w: 8, c: "#9aa59f" },
    { w: 10, c: "#3b5ba9" },
    { w: 12, c: "#c98a0b" },
    { w: 18, c: "#e4bd6a" },
  ];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#f6f7f5", padding: 64, color: "#14231f" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <svg width={66} height={48} viewBox="0 0 247 180">
              <polygon fill="#0c1c3d" points="95,0 244,0 212.2,56 119.2,56 59,162 3,162" />
              <polygon fill="#1f6f5c" points="121.7,78 197.7,78 175,118 99,118" />
              <polygon fill="#1f6f5c" points="88.8,136 143.8,136 119.9,178 64.9,178" />
            </svg>
            <div style={{ display: "flex", fontSize: 36, fontWeight: 800, letterSpacing: -1, color: "#0c1c3d" }}>
              Asesoría Fiscal<span style={{ color: "#1f6f5c", marginLeft: 10 }}>Digital</span>
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: "#15513f", background: "#e3f0eb", borderRadius: 10, padding: "8px 18px" }}>{card.kicker}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", fontSize, fontWeight: 800, letterSpacing: -2, lineHeight: 1.08 }}>{title}</div>
          <div style={{ display: "flex", fontSize: 28, color: "#3d4b47" }}>{`${card.note} · asesoriafiscaldigital.es`}</div>
        </div>
        <div style={{ display: "flex", height: 28, borderRadius: 8, overflow: "hidden" }}>
          {parts.map((p, i) => (
            <div key={i} style={{ width: `${p.w}%`, background: p.c }} />
          ))}
        </div>
      </div>
    ),
    { ...OG_SIZE, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
