import { ENGINE_VERSION } from "@cuadra/tax-engine";
import { z } from "zod";
import { SITE } from "@/content/site";
import { json } from "@/server/http";
import { CalculationEnvelopeSchema, PUBLIC_TOOLS } from "@/server/public-tools";

export const dynamic = "force-static";

/** Especificación OpenAPI 3.1 generada desde los mismos esquemas zod que valida el servidor. */
export function GET() {
  const envelope = z.toJSONSchema(CalculationEnvelopeSchema);
  const paths: Record<string, unknown> = {
    "/tools": {
      get: { operationId: "listTools", summary: "Catálogo de herramientas", responses: { "200": { description: "Catálogo" } } },
    },
  };
  for (const t of PUBLIC_TOOLS) {
    paths[`/tools/${t.restId}`] = {
      post: {
        operationId: t.name,
        summary: t.title,
        description: t.description,
        requestBody: { required: true, content: { "application/json": { schema: z.toJSONSchema(t.inputSchema, { io: "input" }) } } },
        responses: {
          "200": { description: "Resultado", content: { "application/json": { schema: t.outputSchema ? { $ref: "#/components/schemas/CalculationResult" } : { type: "object" } } } },
          "400": { description: "Parámetros no válidos", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          "429": { description: "Límite de solicitudes superado" },
        },
      },
    };
  }
  return json(
    {
      openapi: "3.1.0",
      info: {
        title: "Asesoría Fiscal Digital · API fiscal",
        version: `1.0.0+engine.${ENGINE_VERSION}`,
        description:
          "Cálculos fiscales españoles deterministas y versionados (IRPF, cuota de autónomos, IVA, modelos 111, 115, 130, 303, 390 y 347, tarifa plana, Sociedades...). Cada respuesta incluye desglose, fuentes oficiales, hipótesis y versión de reglas. Resultados orientativos: no constituyen asesoramiento.",
        contact: { url: `${SITE.url}/contacto/`, email: SITE.contact.email },
      },
      servers: [{ url: SITE.apiUrl }],
      paths,
      components: {
        schemas: {
          CalculationResult: envelope,
          Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, issues: { type: "array" } }, required: ["code", "message"] } } },
        },
      },
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
