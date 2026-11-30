import { describe, expect, it } from "vitest";
import { getTool } from "@/content/tools";
import {
  Modelo111InputSchema,
  Modelo115InputSchema,
  calculateModelo111,
  calculateModelo115,
  calculateModelo130,
  getCalculator,
  getParams,
  laPalmaPaymentApplies,
  laPalmaWithholdingPeriod,
} from "./engine-under-test";

/**
 * Disposición adicional 57.ª de la Ley del IRPF (RDL 13/2025 para 2025 y RDL 23/2026 para 2026), apartado 1:
 * «las referencias realizadas a Ceuta y Melilla en dicho artículo [68], en el artículo 101 de esta ley y en su respectivo
 * desarrollo reglamentario lo son también a la isla de La Palma»; apartado 2: solo para «el tipo de retención e ingreso a
 * cuenta [...] satisfechos [...] a partir de la entrada en vigor» del real decreto-ley del año y para «el tipo del pago
 * fraccionado [...] cuyo plazo de presentación no se hubiera iniciado» en esa fecha. Entradas en vigor: 27/11/2025 (RDL 13/2025,
 * BOE del 26) y 10/09/2026 (RDL 23/2026, BOE del 9). Texto del BOE consultado el 30/11/2026.
 */
describe("La Palma: parámetros y ventanas", () => {
  it("las fechas y el primer trimestre salen de los parámetros del ejercicio", () => {
    expect(getParams(2025).laPalma).toEqual({ fromQuarter: 4, entryInForce: "2025-11-27" });
    expect(getParams(2026).laPalma).toEqual({ fromQuarter: 3, entryInForce: "2026-09-10" });
  });

  it("el pago fraccionado alcanzado es el del trimestre que contiene la entrada en vigor y los siguientes (su plazo empieza después)", () => {
    for (const year of [2025, 2026] as const) {
      const p = getParams(year);
      const periods = ([1, 2, 3, 4] as const).map((q) => laPalmaWithholdingPeriod(p, year, q));
      // El primer trimestre alcanzado es el que contiene la fecha: ningún plazo anterior empieza después de ella.
      expect(periods.indexOf("partial") + 1, String(year)).toBe(p.laPalma.fromQuarter);
      expect(([1, 2, 3, 4] as const).map((q) => laPalmaPaymentApplies(p, q))).toEqual([1, 2, 3, 4].map((q) => q >= p.laPalma.fromQuarter));
    }
  });

  it("retenciones: 2025 antes/parcial; 2026 antes/antes/parcial/completo", () => {
    expect(([1, 2, 3, 4] as const).map((q) => laPalmaWithholdingPeriod(getParams(2025), 2025, q))).toEqual(["before", "before", "before", "partial"]);
    expect(([1, 2, 3, 4] as const).map((q) => laPalmaWithholdingPeriod(getParams(2026), 2026, q))).toEqual(["before", "before", "partial", "full"]);
  });
});

describe("Modelo 130 con La Palma (art. 110.2 RIRPF y DA 57.ª LIRPF)", () => {
  // 18.000 € de ingresos y 5.000 € de gastos: rendimiento neto 13.000 €; 20 % = 2.600 €, 8 % = 1.040 €.
  const base = { fiscalYear: 2026 as const, cumulativeIncome: 18000, cumulativeExpenses: 5000, previousYearNetIncome: 15000 };

  it("3T y 4T de 2026: 8 % del rendimiento acumulado (casilla 04) en lugar de 20 %", () => {
    for (const quarter of [3, 4] as const) {
      const out = calculateModelo130({ ...base, quarter, laPalma: true });
      expect(out.result.boxes["03"]).toBe(13000);
      expect(out.result.boxes["04"]).toBe(1040);
      expect(out.result.rate).toBe(8);
      expect(out.result.amountToPay).toBe(1040);
      expect(out.assumptions.join(" ")).toContain("La Palma");
      expect(out.sources.some((s) => s.id === "LIRPF" && (s.reference ?? "").includes("57"))).toBe(true);
    }
    expect(calculateModelo130({ ...base, quarter: 3 }).result.amountToPay).toBe(2600);
  });

  it("1T y 2T de 2026: no se aplica y avisa", () => {
    for (const quarter of [1, 2] as const) {
      const out = calculateModelo130({ ...base, quarter, laPalma: true });
      expect(out.result.boxes["04"]).toBe(2600);
      expect(out.result.rate).toBe(20);
      expect(out.warnings.join(" ")).toContain("La Palma");
    }
  });

  it("2025: solo el 4T (RDL 13/2025)", () => {
    expect(calculateModelo130({ ...base, fiscalYear: 2025, quarter: 3, laPalma: true }).result.boxes["04"]).toBe(2600);
    expect(calculateModelo130({ ...base, fiscalYear: 2025, quarter: 4, laPalma: true }).result.boxes["04"]).toBe(1040);
  });

  it("Ceuta y Melilla: 8 % en cualquier trimestre y no se acumula con La Palma", () => {
    expect(calculateModelo130({ ...base, quarter: 1, ceutaMelilla: true }).result.boxes["04"]).toBe(1040);
    expect(calculateModelo130({ ...base, quarter: 4, ceutaMelilla: true, laPalma: true }).result.boxes["04"]).toBe(1040);
    expect(calculateModelo130({ ...base, quarter: 4, ceutaMelilla: true, laPalma: true }).result.amountToPay).toBe(1040);
  });

  it("los pagos de trimestres anteriores (al 20 %) se restan tal cual y el aviso lo explica", () => {
    // 3T de 2026: 1.040 € − 1.200 € ya pagados (al 20 % en el 2T) = −160 €: nada que ingresar.
    const out = calculateModelo130({ ...base, quarter: 3, laPalma: true, previousPayments: 1200 });
    expect(out.result.boxes["07"]).toBe(-160);
    expect(out.result.amountToPay).toBe(0);
    expect(out.warnings.join(" ")).toContain("casilla 05");
    // Con un pago anterior de 400 €: 1.040 − 400 = 640 €.
    expect(calculateModelo130({ ...base, quarter: 3, laPalma: true, previousPayments: 400 }).result.amountToPay).toBe(640);
  });

  it("sin La Palma ni Ceuta y Melilla el resultado es el de siempre (20 %)", () => {
    const out = calculateModelo130({ fiscalYear: 2025, quarter: 2, cumulativeIncome: 20000, cumulativeExpenses: 8000, previousPayments: 400, cumulativeWithholdings: 500 });
    expect(out.result.rate).toBe(20);
    expect(out.result.amountToPay).toBe(1500);
  });
});

describe("Modelo 111 con La Palma (art. 95.1 RIRPF y DA 57.ª LIRPF)", () => {
  // 2.000 € a profesionales al 15 % y 800 € al 7 %: 300 + 56 = 356 €; reducidos un 60 %: 6 % y 2,8 % → 120 + 22,40 = 142,40 €.
  const prof = { professionalsCount: 2, professionalsPaidGeneral: 2000, professionalsPaidNewActivity: 800 };
  const base = { fiscalYear: 2026 as const, ...prof };

  it("4T de 2026 (todo satisfecho tras el 10/09/2026): 6 % y 2,8 %", () => {
    const out = calculateModelo111({ ...base, quarter: 4, laPalma: true });
    expect(out.result.boxes["09"]).toBe(142.4);
    expect(out.result.professionalWithholdingRate).toBe(6);
    expect(out.result.professionalWithholdingNewRate).toBe(2.8);
    expect(out.result.laPalmaApplied).toBe(true);
    expect(out.sources.some((s) => s.id === "LIRPF" && (s.reference ?? "").includes("57"))).toBe(true);
    expect(calculateModelo111({ ...base, quarter: 4 }).result.boxes["09"]).toBe(356);
  });

  it("1T y 2T de 2026 (antes de la entrada en vigor): tipo normal y aviso", () => {
    for (const quarter of [1, 2] as const) {
      const out = calculateModelo111({ ...base, quarter, laPalma: true });
      expect(out.result.boxes["09"]).toBe(356);
      expect(out.result.laPalmaApplied).toBe(false);
      expect(out.warnings.join(" ")).toContain("10/09/2026");
    }
  });

  it("3T de 2026: solo lo pagado desde el 10/09/2026 lleva el tipo reducido", () => {
    // Del tipo general, 500 € pagados antes (15 % = 75 €) y 1.500 € después (6 % = 90 €); los 800 € del 7 % después (2,8 % = 22,40 €).
    const out = calculateModelo111({ ...base, quarter: 3, laPalma: true, generalPaidBeforeLaPalma: 500 });
    expect(out.result.boxes["09"]).toBe(187.4);
    expect(out.result.boxes["08"]).toBe(2800);
    expect(out.breakdown.some((s) => s.ruleId === "M111.RETENCION_GENERAL_ANTES")).toBe(true);
    expect(out.breakdown.some((s) => s.ruleId === "M111.RETENCION_GENERAL_LA_PALMA")).toBe(true);
    expect(out.warnings.join(" ")).toContain("10/09/2026");
    // Todo pagado antes: tipo normal.
    expect(calculateModelo111({ ...base, quarter: 3, laPalma: true, generalPaidBeforeLaPalma: 2000, newActivityPaidBeforeLaPalma: 800 }).result.boxes["09"]).toBe(356);
    // Sin indicar lo pagado antes se entiende que todo fue después, y se avisa.
    const all = calculateModelo111({ ...base, quarter: 3, laPalma: true });
    expect(all.result.boxes["09"]).toBe(142.4);
    expect(all.warnings.join(" ")).toContain("pagadas antes");
  });

  it("4T de 2025 (RDL 13/2025, 27/11/2025): parcial; 3T de 2025: sin reducción", () => {
    expect(calculateModelo111({ ...base, fiscalYear: 2025, quarter: 4, laPalma: true, generalPaidBeforeLaPalma: 500 }).result.boxes["09"]).toBe(187.4);
    const q3 = calculateModelo111({ ...base, fiscalYear: 2025, quarter: 3, laPalma: true });
    expect(q3.result.boxes["09"]).toBe(356);
    expect(q3.warnings.join(" ")).toContain("27/11/2025");
  });

  it("no se acumula con Ceuta y Melilla: una sola reducción del 60 %", () => {
    const out = calculateModelo111({ ...base, quarter: 1, laPalma: true, ceutaMelilla: true });
    expect(out.result.boxes["09"]).toBe(142.4);
    expect(out.result.laPalmaApplied).toBe(false);
    expect(out.warnings.join(" ")).toContain("no se acumulan");
  });

  it("las nóminas no se recalculan: la retención es la de cada nómina y se avisa", () => {
    const out = calculateModelo111({ fiscalYear: 2026, quarter: 4, laPalma: true, employeesCount: 1, employeesPaid: 3000, employeesWithheld: 300 });
    expect(out.result.boxes["03"]).toBe(300);
    expect(out.result.amountToPay).toBe(300);
    expect(out.warnings.join(" ")).toContain("art. 82");
  });

  it("en un trimestre sin ventana se ignoran los importes «pagadas antes»", () => {
    const out = calculateModelo111({ ...base, quarter: 4, laPalma: true, generalPaidBeforeLaPalma: 500 });
    expect(out.result.boxes["09"]).toBe(142.4);
    expect(out.warnings.join(" ")).toContain("se han ignorado");
  });

  it("rechaza un importe pagado antes mayor que la base", () => {
    expect(Modelo111InputSchema.safeParse({ ...base, quarter: 3, laPalma: true, generalPaidBeforeLaPalma: 2500 }).success).toBe(false);
    expect(Modelo111InputSchema.safeParse({ ...base, quarter: 3, laPalma: true, newActivityPaidBeforeLaPalma: 900 }).success).toBe(false);
  });
});

describe("Modelo 115 con La Palma (art. 100 RIRPF, art. 101.8 y DA 57.ª LIRPF)", () => {
  // 800 € al mes, 3 meses: 2.400 € × 19 % = 456 €; × 7,6 % = 182,40 €.
  const base = { fiscalYear: 2026 as const, monthlyRent: 800 };

  it("4T de 2026: 7,6 % sobre el alquiler sin IVA", () => {
    const out = calculateModelo115({ ...base, quarter: 4, laPalma: true });
    expect(out.result.boxes["03"]).toBe(182.4);
    expect(out.result.withholdingRate).toBe(7.6);
    expect(out.result.monthlyWithholding).toBe(60.8);
    expect(out.result.laPalmaApplied).toBe(true);
    expect(out.sources.some((s) => s.id === "LIRPF" && (s.reference ?? "").includes("57"))).toBe(true);
    expect(calculateModelo115({ ...base, quarter: 4 }).result.boxes["03"]).toBe(456);
  });

  it("1T y 2T de 2026: 19 % y aviso", () => {
    for (const quarter of [1, 2] as const) {
      const out = calculateModelo115({ ...base, quarter, laPalma: true });
      expect(out.result.boxes["03"]).toBe(456);
      expect(out.result.laPalmaApplied).toBe(false);
      expect(out.warnings.join(" ")).toContain("10/09/2026");
    }
  });

  it("3T de 2026: las mensualidades pagadas antes del 10/09/2026 mantienen el 19 %", () => {
    // Julio y agosto antes (2 × 800 × 19 % = 304 €) y septiembre después (800 × 7,6 % = 60,80 €).
    const out = calculateModelo115({ ...base, quarter: 3, laPalma: true, monthsPaidBeforeLaPalma: 2 });
    expect(out.result.boxes["02"]).toBe(2400);
    expect(out.result.boxes["03"]).toBe(364.8);
    expect(out.warnings.join(" ")).toContain("pagaste antes");
    // Sin indicar nada se entiende que todo se pagó después, y se avisa.
    expect(calculateModelo115({ ...base, quarter: 3, laPalma: true }).result.boxes["03"]).toBe(182.4);
    // Las tres antes: tipo normal.
    expect(calculateModelo115({ ...base, quarter: 3, laPalma: true, monthsPaidBeforeLaPalma: 3 }).result.boxes["03"]).toBe(456);
  });

  it("4T de 2025 (RDL 13/2025): octubre y noviembre antes del 27/11/2025, diciembre después", () => {
    const out = calculateModelo115({ ...base, fiscalYear: 2025, quarter: 4, laPalma: true, monthsPaidBeforeLaPalma: 2 });
    expect(out.result.boxes["03"]).toBe(364.8);
    expect(calculateModelo115({ ...base, fiscalYear: 2025, quarter: 3, laPalma: true }).result.boxes["03"]).toBe(456);
  });

  it("no se acumula con Ceuta y Melilla y respeta los supuestos sin retención", () => {
    expect(calculateModelo115({ ...base, quarter: 1, laPalma: true, ceutaMelilla: true }).result.boxes["03"]).toBe(182.4);
    const exempt = calculateModelo115({ ...base, quarter: 4, laPalma: true, exemption: "housing_employees" });
    expect(exempt.result.boxes["03"]).toBe(0);
    expect(exempt.result.withholdingApplies).toBe(false);
  });

  it("rechaza más mensualidades anteriores que meses del trimestre", () => {
    expect(Modelo115InputSchema.safeParse({ ...base, quarter: 3, laPalma: true, monthsInQuarter: 1, monthsPaidBeforeLaPalma: 2 }).success).toBe(false);
  });
});

describe("La Palma: formularios y textos de las calculadoras 130, 111 y 115", () => {
  const json = (v: unknown) => JSON.stringify(v);
  const tools = { "modelo-130": getTool("modelo-130")!, "modelo-111": getTool("modelo-111")!, "modelo-115": getTool("modelo-115")! };

  it("cada formulario tiene el campo de La Palma y todos sus campos existen en el esquema del motor", () => {
    const shape = (id: string) => {
      const schema = getCalculator(id)!.inputSchema as unknown as { shape?: Record<string, unknown>; _def?: { schema?: { shape: Record<string, unknown> } } };
      return Object.keys(schema.shape ?? schema._def!.schema!.shape);
    };
    for (const [id, tool] of Object.entries(tools)) {
      const names = tool.fields.map((f) => f.name);
      expect(names, id).toContain("laPalma");
      for (const name of names) expect(shape(id), `${id}.${name}`).toContain(name);
    }
    expect(tools["modelo-130"].fields.map((f) => f.name)).toContain("ceutaMelilla");
    expect(tools["modelo-111"].fields.map((f) => f.name)).toEqual(expect.arrayContaining(["generalPaidBeforeLaPalma", "newActivityPaidBeforeLaPalma"]));
    expect(tools["modelo-115"].fields.map((f) => f.name)).toContain("monthsPaidBeforeLaPalma");
  });

  it("los textos citan la disposición adicional 57.ª, los dos reales decretos-ley y sus fechas", () => {
    for (const [id, tool] of Object.entries(tools)) {
      const t = json(tool);
      expect(t, id).toContain("disposición adicional 57.ª");
      expect(t, id).toContain("Real Decreto-ley 13/2025");
      expect(t, id).toContain("Real Decreto-ley 23/2026");
      expect(t, id).toContain("27 de noviembre de 2025");
      expect(t, id).toContain("10 de septiembre de 2026");
    }
  });

  it("el 130 ya no promete un 20 % fijo en la casilla 04 y muestra el porcentaje aplicado", () => {
    const t = tools["modelo-130"];
    expect(json(t.highlights)).not.toContain("20 % del rendimiento");
    expect(t.highlights.map((h) => h.path)).toContain("rate");
  });
});

describe("aviso de La Palma en el 130 (revisión)", () => {
  it("no indica llevar el negativo a la casilla 15", async () => {
    const mod = await import("../../packages/tax-engine/src/modules/modelos");
    const src = (await import("node:fs")).readFileSync("packages/tax-engine/src/modules/modelos.ts", "utf8");
    expect(mod).toBeTruthy();
    expect(src).not.toMatch(/restar en los pagos siguientes del mismo año \(casilla 15\)/);
  });
});
