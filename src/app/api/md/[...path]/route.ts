import { SITE } from "@/content/site";
import { pageMarkdown } from "@/server/agent-markdown";

/**
 * /api/md/<ruta>/: versión Markdown de una página del catálogo. `/api/md/index/` es la portada.
 * Se llega desde `<ruta>.md` (src/proxy.ts); no hay negociación por Accept en la URL HTML.
 * No se indexa: la canónica es la página HTML.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const route = path.length === 1 && path[0] === "index" ? "/" : `/${path.join("/")}/`;
  const md = pageMarkdown(route);
  if (md === null) {
    return new Response("No disponible\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex" } });
  }
  return new Response(md, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "X-Robots-Tag": "noindex",
      Link: `<${SITE.url}${route}>; rel="canonical"`,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
