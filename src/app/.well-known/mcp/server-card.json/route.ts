import { CORS_HEADERS, json } from "@/server/http";
import { mcpServerCard } from "@/server/mcp-info";

export const dynamic = "force-static";

/** MCP Server Card (SEP-1649): descubrimiento del servidor MCP sin tener que conectarse. */
export function GET() {
  return json(mcpServerCard(), { headers: { "Cache-Control": "public, max-age=3600" } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
