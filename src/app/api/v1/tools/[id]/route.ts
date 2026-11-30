import { CORS_HEADERS, checkRate, json, readJson } from "@/server/http";
import { findPublicTool, runPublicTool } from "@/server/public-tools";

/**
 * POST /v1/tools/{id} — ejecuta una herramienta pública.
 * Mismo código que el servidor MCP: idéntico resultado para idéntica entrada.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rate = checkRate("api", req);
  if (!rate.ok) return json({ error: { code: "rate_limited", message: "Demasiadas solicitudes. Vuelve a intentarlo en unos segundos." } }, { status: 429, headers: rate.headers });
  if (!findPublicTool(id)) return json({ error: { code: "tool_not_found", message: `No existe la herramienta ${id}` } }, { status: 404, headers: rate.headers });
  const body = await readJson(req);
  if (!body.ok) return json({ error: { code: "invalid_body", message: body.message } }, { status: 400, headers: rate.headers });
  const out = runPublicTool(id, body.value);
  if (!out.ok) return json({ error: out.error }, { status: out.status, headers: rate.headers });
  return json(out.data, { headers: rate.headers });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
