import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CORS_HEADERS, checkRate, json } from "@/server/http";
import { createPublicMcpServer } from "@/server/mcp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Servidor MCP remoto (Streamable HTTP, sin estado, respuestas JSON).
 * Público: https://asesoriafiscaldigital.es/api/mcp (dominio raíz; los subdominios mcp.* y api.* no existen, ver SITE.mcpUrl).
 * Fase actual: solo herramientas públicas sin datos personales, sin autenticación.
 * Las herramientas de cuenta exigirán OAuth 2.1 (ver docs/MCP.md).
 */
async function handle(req: Request): Promise<Response> {
  const rate = checkRate("mcp", req);
  if (!rate.ok) {
    return json({ jsonrpc: "2.0", error: { code: -32000, message: "Rate limit exceeded" }, id: null }, { status: 429, headers: rate.headers });
  }
  const server = createPublicMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 256 * 1024,
  });
  await server.connect(transport);
  try {
    const res = await transport.handleRequest(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries({ ...CORS_HEADERS, ...rate.headers })) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  } finally {
    // En modo JSON la respuesta ya está completa; cerramos para liberar recursos.
    void transport.close();
    void server.close();
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
