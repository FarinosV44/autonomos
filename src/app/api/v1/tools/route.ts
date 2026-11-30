import { ENGINE_VERSION, listParamSets } from "@cuadra/tax-engine";
import { z } from "zod";
import { CORS_HEADERS, json } from "@/server/http";
import { PUBLIC_TOOLS } from "@/server/public-tools";

export const dynamic = "force-static";

/** GET /v1/tools — catálogo de herramientas con su JSON Schema de entrada. */
export function GET() {
  return json(
    {
      engineVersion: ENGINE_VERSION,
      rulesets: listParamSets().map((p) => ({ year: p.year, version: p.version, status: p.status, updatedAt: p.updatedAt })),
      tools: PUBLIC_TOOLS.map((t) => ({
        id: t.restId,
        mcpName: t.name,
        title: t.title,
        description: t.description,
        endpoint: `/v1/tools/${t.restId}`,
        inputSchema: z.toJSONSchema(t.inputSchema, { io: "input" }),
      })),
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
