import "server-only";
import { CALCULATORS } from "@cuadra/tax-engine";
import { z } from "zod";

/**
 * Firma compacta de la entrada de cada calculadora, generada desde su esquema zod (la misma fuente que valida).
 * Va en la descripción de la herramienta `calcular`, dentro del prefijo cacheado: es más corta que el JSON Schema
 * completo y no cambia mientras no cambie el motor.
 */

interface Node {
  type?: string | string[];
  properties?: Record<string, Node>;
  required?: string[];
  items?: Node;
  anyOf?: Node[];
  oneOf?: Node[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  description?: string;
  maxItems?: number;
  format?: string;
  pattern?: string;
}

function typeSig(n: Node, depth: number): string {
  const alts = n.anyOf ?? n.oneOf;
  if (alts) {
    if (alts.every((a) => a.const !== undefined)) return alts.map((a) => JSON.stringify(a.const)).join("|");
    return alts.map((a) => typeSig(a, depth)).join(" | ");
  }
  if (n.enum) return n.enum.map((v) => JSON.stringify(v)).join("|");
  if (n.const !== undefined) return JSON.stringify(n.const);
  const t = Array.isArray(n.type) ? n.type.join("|") : n.type;
  if (t === "object" || n.properties) return objectSig(n, depth + 1);
  if (t === "array") return `${typeSig(n.items ?? {}, depth)}[]${n.maxItems ? ` (máx. ${n.maxItems})` : ""}`;
  if (t === "integer") return "entero";
  if (t === "number") return "número";
  if (t === "boolean") return "booleano";
  if (t === "string") return n.format === "date" || n.pattern?.includes("{4}-") ? "fecha AAAA-MM-DD" : "texto";
  return "valor";
}

function objectSig(n: Node, depth: number): string {
  const props = Object.entries(n.properties ?? {});
  if (props.length === 0) return "{}";
  const req = new Set(n.required ?? []);
  const parts = props.map(([k, p]) => {
    const def = p.default !== undefined ? ` = ${JSON.stringify(p.default)}` : "";
    const desc = p.description && depth <= 1 ? ` («${p.description.replace(/\s+/g, " ").slice(0, 160)}»)` : "";
    return `${k}${req.has(k) && p.default === undefined ? "" : "?"}: ${typeSig(p, depth)}${def}${desc}`;
  });
  return `{ ${parts.join("; ")} }`;
}

/** Firma de entrada de una calculadora del registro del motor. */
export function calculatorSignature(schema: z.ZodType): string {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Node;
  return objectSig(json, 0);
}

/** Catálogo legible (id, título, descripción y firma) en el orden estable del registro. */
export function calculatorCatalogText(): string {
  return CALCULATORS.map((c) => `- ${c.id}: ${c.title}. ${c.description}\n  Entrada: ${calculatorSignature(c.inputSchema)}`).join("\n");
}
