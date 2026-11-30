import { llmsTxt } from "@/server/agent-markdown";

export const dynamic = "force-static";

/** Índice para asistentes de IA (llmstxt.org), desde el mismo catálogo que el sitemap. */
export function GET() {
  return new Response(llmsTxt(), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
