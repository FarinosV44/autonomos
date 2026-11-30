import "server-only";
import { getKnowledge, KNOWLEDGE, searchKnowledge } from "@cuadra/fiscal-knowledge";
import { CALCULATORS, ENGINE_VERSION } from "@cuadra/tax-engine";
import { z } from "zod";

/**
 * Capa de servicio común para TODOS los canales públicos (API REST /api/v1 y servidor MCP).
 * Las herramientas son deterministas, sin estado y sin datos personales.
 */

export interface PublicTool {
  name: string;
  restId: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  /** Esquema de salida (si es el sobre estándar del motor). */
  outputSchema?: z.ZodObject;
  execute: (input: unknown) => unknown;
}

/** Sobre de resultado del motor (ver packages/tax-engine/src/types.ts). */
export const CalculationEnvelopeSchema = z
  .object({
    calculationId: z.string(),
    calculation: z.string(),
    engineVersion: z.string(),
    rulesetVersion: z.string(),
    fiscalYear: z.number(),
    region: z.string().optional(),
    regime: z.string().optional(),
    currency: z.literal("EUR"),
    result: z.record(z.string(), z.unknown()),
    breakdown: z.array(z.object({ ruleId: z.string(), label: z.string(), value: z.union([z.number(), z.string()]), unit: z.string().optional(), detail: z.string().optional() })),
    sources: z.array(z.object({ id: z.string(), title: z.string(), url: z.string(), reference: z.string().optional() })),
    assumptions: z.array(z.string()),
    limitations: z.array(z.string()),
    warnings: z.array(z.string()),
    parameterStatus: z.string(),
    reviewStatus: z.string(),
    normativeUpdatedAt: z.string(),
    isEstimate: z.literal(true),
  })
  .describe("Resultado fiscal estructurado y trazable");

const SearchInput = z.object({
  query: z.string().min(2).max(300).describe("Pregunta o palabras clave en español, p. ej. 'gastos deducibles suministros'"),
  limit: z.number().int().min(1).max(10).default(5),
});

const RegimeInput = z.object({
  id: z.enum(KNOWLEDGE.map((k) => k.id) as [string, ...string[]]).describe("Identificador de la ficha"),
});

const knowledgeDisclaimer =
  "Información general revisable, no asesoramiento personalizado. Comprueba el estado normativo (status) y las fuentes oficiales citadas.";

export const PUBLIC_TOOLS: PublicTool[] = [
  ...CALCULATORS.map<PublicTool>((c) => ({
    name: c.mcpName,
    restId: c.id,
    title: c.title,
    description: c.description,
    inputSchema: c.inputSchema,
    outputSchema: c.id === "tax-calendar" ? undefined : CalculationEnvelopeSchema,
    execute: (input) => c.run(input),
  })),
  {
    name: "search_tax_regulations",
    restId: "search-tax-regulations",
    title: "Buscar normativa fiscal",
    description:
      "Busca en la base de conocimiento fiscal revisada de Asesoría Fiscal Digital (regímenes, obligaciones, reformas). Devuelve fichas con estado normativo (vigente, publicada pendiente de convalidación, proyecto, propuesta) y fuentes oficiales. No contiene jurisprudencia.",
    inputSchema: SearchInput,
    execute: (input) => {
      const i = SearchInput.parse(input);
      return { query: i.query, results: searchKnowledge(i.query, i.limit), disclaimer: knowledgeDisclaimer, engineVersion: ENGINE_VERSION };
    },
  },
  {
    name: "get_tax_regime_information",
    restId: "tax-regime-information",
    title: "Ficha de régimen u obligación fiscal",
    description: `Devuelve una ficha completa de la base de conocimiento por su identificador. Identificadores disponibles: ${KNOWLEDGE.map((k) => k.id).join(", ")}.`,
    inputSchema: RegimeInput,
    execute: (input) => {
      const i = RegimeInput.parse(input);
      return { entry: getKnowledge(i.id), disclaimer: knowledgeDisclaimer };
    },
  },
];

export function findPublicTool(nameOrId: string): PublicTool | undefined {
  return PUBLIC_TOOLS.find((t) => t.name === nameOrId || t.restId === nameOrId);
}

export type ToolOutcome = { ok: true; data: unknown } | { ok: false; status: 400 | 404 | 500; error: { code: string; message: string; issues?: unknown } };

/** Ejecuta una herramienta con validación estricta y errores normalizados. */
export function runPublicTool(nameOrId: string, input: unknown): ToolOutcome {
  const tool = findPublicTool(nameOrId);
  if (!tool) return { ok: false, status: 404, error: { code: "tool_not_found", message: `No existe la herramienta ${nameOrId}` } };
  try {
    return { ok: true, data: tool.execute(input ?? {}) };
  } catch (e) {
    if (e instanceof z.ZodError) {
      return { ok: false, status: 400, error: { code: "invalid_input", message: "Parámetros no válidos", issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } };
    }
    console.error("[public-tools] fallo interno", { tool: nameOrId, error: e instanceof Error ? e.message : "desconocido" });
    return { ok: false, status: 500, error: { code: "internal_error", message: "Error interno al calcular" } };
  }
}
