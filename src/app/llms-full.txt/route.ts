import { llmsFullTxt } from "@/server/agent-markdown";

// Las páginas de modelos incluyen los próximos plazos: se regenera cada día.
export const revalidate = 86400;

/** Contenido completo de calculadoras, modelos y guías en Markdown, para LLM. */
export function GET() {
  return new Response(llmsFullTxt(), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
