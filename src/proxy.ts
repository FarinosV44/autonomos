import { NextResponse, type NextRequest } from "next/server";
import { SITE } from "@/content/site";
import { privateAreaProxy } from "@/lib/supabase/proxy";

/**
 * Enrutado por host (una sola app Next en Hostinger, ver docs/adr/0001):
 *   mcp.<dominio>/mcp      → /api/mcp
 *   api.<dominio>/v1/...   → /api/v1/...
 * Además añade la barra final a las páginas (trailingSlash) sin redirigir las APIs,
 * porque un 308 sobre POST rompe algunos clientes MCP.
 */
export async function proxy(req: NextRequest) {
  const url = req.nextUrl;
  const host = (req.headers.get("host") ?? "").toLowerCase();
  const path = url.pathname;

  if (host.startsWith("mcp.")) {
    if (path === "/mcp" || path === "/mcp/") return NextResponse.rewrite(new URL("/api/mcp", url));
    if (path === "/" || path === "") return NextResponse.redirect(new URL("/mcp/", SITE.url), 302);
    return NextResponse.rewrite(new URL(`/api/mcp-not-found`, url));
  }

  if (host.startsWith("api.")) {
    if (path.startsWith("/v1")) return NextResponse.rewrite(new URL(`/api${path.replace(/\/$/, "")}`, url));
    return NextResponse.rewrite(new URL(`/api/v1/openapi.json`, url));
  }

  // Áreas privadas: sesión obligatoria (primera barrera; la real es RLS + comprobaciones en servidor).
  if (path.startsWith("/app/") || path === "/app" || path.startsWith("/admin/") || path === "/admin") {
    if (!path.endsWith("/")) return NextResponse.redirect(new URL(`${path}/`, req.url).toString(), 308);
    return privateAreaProxy(req);
  }

  const isApi = path.startsWith("/api/");
  const isFile = /\.[a-z0-9]+$/i.test(path);
  const isRead = req.method === "GET" || req.method === "HEAD";

  // Agentes de IA: versión Markdown con `<ruta>.md` o con `Accept: text/markdown` (patrón de ECC).
  // Solo se sirven páginas del catálogo público (src/server/agent-markdown.ts); el resto da 404.
  if (isRead && !isApi) {
    const wantsMd = path.endsWith(".md") || (!isFile && (req.headers.get("accept") ?? "").includes("text/markdown"));
    if (wantsMd) {
      const base = path.replace(/\.md$/, "").replace(/\/+$/, "");
      const target = base === "" || base === "/index" ? "/api/md/index/" : `/api/md${base}/`;
      return NextResponse.rewrite(new URL(target, req.url));
    }
  }
  if (!isApi && !isFile && !path.endsWith("/") && isRead) {
    // URL nativa: NextURL normaliza la barra final según la configuración y la perdería.
    const to = new URL(req.url);
    to.pathname = `${path}/`;
    return NextResponse.redirect(to.toString(), 308);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/|favicon|icons/|opengraph-image|manifest.webmanifest|robots.txt|sitemap.xml).*)"],
};
