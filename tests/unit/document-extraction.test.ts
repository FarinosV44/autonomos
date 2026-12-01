/**
 * Lectura con IA: esquema de salida estructurada (sin uniones ni opcionales, dentro de los límites del API), validación
 * en servidor con zod, conversión a céntimos sin coma flotante, «vacío → null» (nunca se inventa) y NIF con control.
 */
import { describe, expect, it } from "vitest";
import { DOC_CATEGORY_KEYS, engineCategoryFor } from "@/lib/documents/categories";
import { EXTRACTION_JSON_SCHEMA, parseAmountCents, parseIsoDate, parseModelJson, parseRate, StoredExtraction, WireExtraction } from "@/lib/documents/extraction";
import { checkSpanishTaxId, looksLikeEuVatId, normalizeTaxId } from "@/lib/tax-id";
import { EXPENSE_CATEGORY_KEYS } from "@cuadra/tax-engine";
import { extraction, field, wire } from "./document-fixtures";

type Node = Record<string, unknown>;
function walk(node: unknown, visit: (n: Node, path: string) => void, path = "$"): void {
  if (!node || typeof node !== "object") return;
  const n = node as Node;
  visit(n, path);
  for (const [k, v] of Object.entries(n)) {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, visit, path + "." + k + "[" + i + "]"));
    else walk(v, visit, path + "." + k);
  }
}

describe("esquema JSON para output_config.format", () => {
  it("todos los objetos: additionalProperties false y todas sus propiedades obligatorias (0 opcionales)", () => {
    let objects = 0;
    walk(EXTRACTION_JSON_SCHEMA, (n, path) => {
      if (n.type !== "object") return;
      objects += 1;
      expect(n.additionalProperties, path).toBe(false);
      expect([...(n.required as string[])].sort(), path).toEqual(Object.keys(n.properties as Node).sort());
    });
    expect(objects).toBeGreaterThan(3);
  });

  it("sin uniones (anyOf, oneOf o tipos múltiples) ni restricciones que el API no admite", () => {
    walk(EXTRACTION_JSON_SCHEMA, (n, path) => {
      for (const k of ["anyOf", "oneOf", "allOf", "not", "minimum", "maximum", "minLength", "maxLength", "pattern", "$ref"]) expect(n[k], path + "." + k).toBeUndefined();
      if ("type" in n) expect(typeof n.type, path).toBe("string");
    });
  });

  it("las categorías y tipos de documento del esquema son los de la aplicación; cada categoría tiene equivalente en el motor", () => {
    const props = (EXTRACTION_JSON_SCHEMA as { properties: Record<string, { enum?: string[] }> }).properties;
    expect(props.category.enum).toEqual([...DOC_CATEGORY_KEYS]);
    expect(DOC_CATEGORY_KEYS).toHaveLength(19);
    for (const c of DOC_CATEGORY_KEYS) expect(EXPENSE_CATEGORY_KEYS).toContain(engineCategoryFor(c));
    expect(props.document_type.enum).toEqual(["factura", "simplificada", "rectificativa", "abono", "extranjera", "otro"]);
  });
});

describe("validación del formato del cable (zod)", () => {
  it("acepta una lectura completa y la convierte: vacío → null, importes en céntimos", () => {
    const e = extraction();
    expect(e.totalCents).toEqual({ value: 12100, confidence: "high" });
    expect(e.dueDate.value).toBeNull();
    expect(e.vatBreakdown[0]).toEqual({ rate: 21, baseCents: 10000, vatCents: 2100, surchargeRate: null, surchargeCents: null });
    expect(StoredExtraction.safeParse(e).success).toBe(true);
  });

  it("rechaza propiedades de más, tipos erróneos y enum desconocidos; tolera mayúsculas en los enum", () => {
    expect(WireExtraction.safeParse({ ...wire(), extra: 1 }).success).toBe(false);
    expect(WireExtraction.safeParse({ ...wire(), total: { value: 121, confidence: "high" } }).success).toBe(false);
    expect(WireExtraction.safeParse({ ...wire(), category: "joyeria" }).success).toBe(false);
    expect(WireExtraction.safeParse({ ...wire(), category: "Combustible", document_type: "Simplificada" }).success).toBe(true);
  });

  it("parseModelJson: texto que no es JSON o no cumple el esquema no se usa", () => {
    expect(parseModelJson("no soy json")).toEqual({ ok: false, reason: "not_json" });
    expect(parseModelJson(JSON.stringify({ total: 1 }))).toEqual({ ok: false, reason: "schema" });
    expect(parseModelJson(JSON.stringify(wire())).ok).toBe(true);
  });

  it("un valor que no se puede interpretar (o ambiguo) queda como null y se anota (nunca se inventa)", () => {
    const e = extraction({ issue_date: field("2026-02-30"), total: field("ciento veintiuno") });
    expect(e.issueDate.value).toBeNull();
    expect(e.totalCents.value).toBeNull();
    expect(e.unreadable).toEqual(expect.arrayContaining(["issue_date", "total"]));
  });
});

describe("conversiones sin coma flotante", () => {
  it("importes", () => {
    expect(parseAmountCents("0.1")).toBe(10);
    expect(parseAmountCents("1234.5")).toBe(123450);
    expect(parseAmountCents("-12.3456")).toBe(-1235);
    // «5.000» o «5,000» (¿cinco mil o cinco?): ambiguo, se trata como ilegible.
    expect(parseAmountCents("5.000")).toBeNull();
    expect(parseAmountCents("5,000")).toBeNull();
    expect(parseAmountCents("-12.345")).toBeNull();
    expect(parseAmountCents("0.125")).toBe(13);
    expect(parseAmountCents("12,30")).toBe(1230);
    expect(parseAmountCents("1.234,56")).toBeNull();
    expect(parseAmountCents("12 €")).toBe(1200);
    expect(parseAmountCents("")).toBeNull();
    expect(parseAmountCents("1e5")).toBeNull();
  });
  it("porcentajes y fechas", () => {
    expect(parseRate("21")).toBe(21);
    expect(parseRate("5,2 %")).toBe(5.2);
    expect(parseRate("121")).toBeNull();
    expect(parseIsoDate("2026-11-15")).toBe("2026-11-15");
    expect(parseIsoDate("15/11/2026")).toBeNull();
    expect(parseIsoDate("2025-02-29")).toBeNull();
  });
});

describe("NIF español", () => {
  it("DNI, NIE, entidad y especiales con su control", () => {
    expect(checkSpanishTaxId("12345678Z")).toMatchObject({ valid: true, kind: "dni" });
    expect(checkSpanishTaxId("12345678A").valid).toBe(false);
    expect(checkSpanishTaxId("X1234567L")).toMatchObject({ valid: true, kind: "nie" });
    expect(checkSpanishTaxId("X1234567T").valid).toBe(false);
    expect(checkSpanishTaxId("B12345674")).toMatchObject({ valid: true, kind: "entidad" });
    expect(checkSpanishTaxId("B12345675").valid).toBe(false);
    expect(checkSpanishTaxId("Q1234567D").valid).toBe(true);
    expect(checkSpanishTaxId("Q12345674").valid).toBe(false);
    expect(checkSpanishTaxId("b-1234567.4").valid).toBe(true);
    expect(normalizeTaxId("ESB12345674")).toBe("B12345674");
    expect(checkSpanishTaxId("ESB12345674").valid).toBe(true);
  });
  it("NIF-IVA de otros países: solo la forma", () => {
    expect(looksLikeEuVatId("DE123456789")).toBe(true);
    expect(looksLikeEuVatId("US123456789")).toBe(false);
  });
});
