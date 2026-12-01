/**
 * Validación determinista de lo leído (céntimos enteros): factura ordinaria, ticket de supermercado, varios tipos con
 * recargo, retención, rectificativa en negativo, factura extranjera en USD, incompleta, NIF erróneo, destinatario
 * ajeno, fechas imposibles y escalado al modelo mayor solo por motivos de lectura.
 */
import { describe, expect, it } from "vitest";
import { escalationReason, pctOf, validateExtraction } from "@/lib/documents/validate";
import { ctx, extraction, field } from "./document-fixtures";

const run = (o: Parameters<typeof extraction>[0] = {}, c = ctx) => {
  const e = extraction(o);
  const v = validateExtraction(e, c);
  return { e, v, reason: escalationReason(e, v) };
};
const fieldsOf = (v: ReturnType<typeof validateExtraction>) => v.issues.map((i) => i.field);

describe("casos de lectura", () => {
  it("factura ordinaria correcta: todo en verde, gasto a tu nombre, sin escalar", () => {
    const { v, reason } = run();
    expect(v.issues).toEqual([]);
    expect(v.arithmeticOk).toBe(true);
    expect(v.overall).toBe("high");
    expect(v.direction).toBe("received");
    expect(reason).toBeNull();
  });

  it("ticket de supermercado con dos tipos (10 % y 21 %), IVA incluido", () => {
    const { v, reason } = run({
      document_type: "simplificada",
      recipient_name: field(""),
      recipient_tax_id: field(""),
      total: field("15.00"),
      lines: [
        { description: "Leche", quantity: "2", unit_price: "", discount: "", base: "", vat_rate: "10" },
        { description: "Detergente", quantity: "1", unit_price: "", discount: "", base: "", vat_rate: "21" },
      ],
      vat_breakdown: [
        { rate: "10", base: "9.09", vat: "0.91", surcharge_rate: "", surcharge: "" },
        { rate: "21", base: "4.13", vat: "0.87", surcharge_rate: "", surcharge: "" },
      ],
    });
    expect(v.arithmeticOk).toBe(true);
    expect(v.issues).toEqual([]);
    expect(v.notes.join(" ")).toMatch(/factura simplificada/);
    expect(reason).toBeNull();
  });

  it("varios tipos con recargo de equivalencia: cuadra y avisa de que el recargo no es IVA deducible", () => {
    const { v } = run({
      total: field("181.90"),
      vat_breakdown: [
        { rate: "21", base: "100.00", vat: "21.00", surcharge_rate: "5.2", surcharge: "5.20" },
        { rate: "10", base: "50.00", vat: "5.00", surcharge_rate: "1.4", surcharge: "0.70" },
      ],
    });
    expect(v.arithmeticOk).toBe(true);
    expect(v.issues).toEqual([]);
    expect(v.notes.join(" ")).toMatch(/recargo de equivalencia/);
  });

  it("recargo que no corresponde al tipo de IVA: aviso", () => {
    const { v } = run({ total: field("126.40"), vat_breakdown: [{ rate: "21", base: "100.00", vat: "21.00", surcharge_rate: "1.4", surcharge: "1.40" }], lines: [] });
    expect(v.issues.some((i) => i.message.includes("Recargo de equivalencia del 1,4 %"))).toBe(true);
  });

  it("factura de profesional con retención del 15 %: base + IVA − retención = total", () => {
    const ok = run({ total: field("1060.00"), withholding_rate: field("15"), withholding_amount: field("150.00"), vat_breakdown: [{ rate: "21", base: "1000.00", vat: "210.00", surcharge_rate: "", surcharge: "" }], lines: [] });
    expect(ok.v.arithmeticOk).toBe(true);
    expect(ok.v.issues).toEqual([]);
    const bad = run({ total: field("1210.00"), withholding_rate: field("15"), withholding_amount: field("150.00"), vat_breakdown: [{ rate: "21", base: "1000.00", vat: "210.00", surcharge_rate: "", surcharge: "" }], lines: [] });
    expect(bad.v.arithmeticOk).toBe(false);
    expect(fieldsOf(bad.v)).toContain("total");
    expect(bad.v.confidence.total).toBe("low");
    expect(bad.reason).toBe("arithmetic");
  });

  it("rectificativa con importes negativos: válida; el mismo negativo en una factura normal se señala", () => {
    const neg = { total: field("-121.00"), vat_breakdown: [{ rate: "21", base: "-100.00", vat: "-21.00", surcharge_rate: "", surcharge: "" }], lines: [] };
    const rect = run({ ...neg, document_type: "rectificativa" });
    expect(rect.v.arithmeticOk).toBe(true);
    expect(rect.v.issues).toEqual([]);
    const normal = run(neg);
    expect(fieldsOf(normal.v)).toContain("document_type");
  });

  it("factura extranjera en USD: no se comprueba el NIF español ni los tipos, pide convertir a euros y NO escala", () => {
    const { v, reason } = run({
      document_type: "extranjera",
      currency: field("USD"),
      issuer_name: field("Cloud Hosting Inc."),
      issuer_tax_id: field("US123456789"),
      recipient_tax_id: field(""),
      total: field("200.00"),
      vat_breakdown: [{ rate: "0", base: "200.00", vat: "0.00", surcharge_rate: "", surcharge: "" }],
      lines: [],
    });
    expect(v.foreign).toBe(true);
    expect(v.arithmeticOk).toBe(true);
    expect(v.issues.map((i) => [i.field, i.kind])).toEqual([["currency", "business"]]);
    expect(v.confidence.currency).toBe("low");
    expect(reason).toBeNull();
  });

  it("incompleta (sin total ni fecha): campos marcados y escalado por datos clave", () => {
    const { v, reason } = run({ total: field(""), issue_date: field("") });
    expect(fieldsOf(v)).toEqual(expect.arrayContaining(["total", "issue_date"]));
    expect(v.arithmeticOk).toBeNull();
    expect(reason).toBe("missing_key_fields");
  });
});

describe("comprobaciones concretas", () => {
  it("cuota de un tipo que no cuadra con su base", () => {
    const { v, reason } = run({ total: field("125.00"), vat_breakdown: [{ rate: "21", base: "100.00", vat: "25.00", surcharge_rate: "", surcharge: "" }] });
    expect(v.issues.some((i) => i.field === "vat_breakdown" && i.level === "low")).toBe(true);
    expect(reason).not.toBeNull();
  });

  it("NIF del emisor con control erróneo: posible error de lectura → escala", () => {
    const { v, reason } = run({ issuer_tax_id: field("B12345675") });
    expect(fieldsOf(v)).toContain("issuer_tax_id");
    expect(reason).toBe("validation_failed");
  });

  it("factura a nombre de otro NIF: se avisa, pero no se paga otra lectura", () => {
    const { v, reason } = run({ recipient_tax_id: field("X1234567L") });
    expect(v.issues).toEqual([expect.objectContaining({ field: "recipient_tax_id", kind: "business", level: "low" })]);
    expect(reason).toBeNull();
  });

  it("si el emisor eres tú, es un ingreso (factura emitida)", () => {
    const { v } = run({ issuer_tax_id: field("12345678Z"), recipient_tax_id: field("B12345674") });
    expect(v.direction).toBe("issued");
  });

  it("año imposible (antes de 2000 o más allá del año que viene): mal leída y escala", () => {
    const r = run({ issue_date: field("1926-11-15") });
    expect(r.v.issues).toEqual([expect.objectContaining({ field: "issue_date", level: "low" })]);
    expect(r.reason).toBe("validation_failed");
  });

  it("fecha posterior a hoy o vencimiento anterior a la emisión", () => {
    expect(fieldsOf(run({ issue_date: field("2027-03-01") }).v)).toContain("issue_date");
    expect(fieldsOf(run({ due_date: field("2026-10-01") }).v)).toContain("due_date");
  });

  it("tipo de IVA no vigente (5 %) o inexistente (17 %)", () => {
    const five = run({ total: field("105.00"), vat_breakdown: [{ rate: "5", base: "100.00", vat: "5.00", surcharge_rate: "", surcharge: "" }], lines: [] });
    expect(five.v.issues).toEqual([expect.objectContaining({ level: "medium", kind: "business" })]);
    const seventeen = run({ total: field("117.00"), vat_breakdown: [{ rate: "17", base: "100.00", vat: "17.00", surcharge_rate: "", surcharge: "" }], lines: [] });
    expect(seventeen.v.issues).toEqual([expect.objectContaining({ level: "low", kind: "extraction" })]);
  });

  it("sin resumen por tipos: se calcula con las líneas y se avisa", () => {
    const { v } = run({ vat_breakdown: [] });
    expect(v.breakdownFromLines).toBe(true);
    expect(v.arithmeticOk).toBe(true);
    expect(v.issues).toEqual([expect.objectContaining({ field: "vat_breakdown", level: "medium" })]);
  });

  it("baja confianza del propio modelo en el total → escala aunque las cuentas cuadren", () => {
    expect(run({ total: field("121.00", "low") }).reason).toBe("low_confidence");
  });

  it("documento poco legible → escala", () => {
    expect(run({ legibility: "mala" }).reason).toBe("low_legibility");
  });

  it("pctOf redondea al céntimo, mitad hacia fuera, con tipos decimales", () => {
    expect(pctOf(10000, 21)).toBe(2100);
    expect(pctOf(1050, 5.2)).toBe(55);
    expect(pctOf(-1050, 5.2)).toBe(-55);
    expect(pctOf(250, 10)).toBe(25);
    expect(pctOf(5, 10)).toBe(1);
  });
});
