import { calculateDecisions2027, calculateRentaAutonomo } from "@cuadra/tax-engine";
import { describe, expect, it } from "vitest";
import { toDecisionsInput } from "@/content/decisiones-2027";
import { summarize, type InvoiceRow, type ProfileRow } from "@/server/account";
import { decisionsInitialValues, hasLedgerData, rentaInitialValues } from "@/server/prefill";

const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1986, descendants_ages: [4], onboarding_step: "done",
};
let n = 0;
const inv = (date: string, direction: "issued" | "received", base: number, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: `i${n++}`, direction, number: null, issue_date: date, counterparty_name: null, concept: null,
  base_cents: base * 100, vat_rate: 21, vat_cents: base * 21, withholding_cents: 0, total_cents: base * 121,
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});
const NOW = new Date("2026-12-01T10:00:00Z");
const ISSUED = ["2026-02-10", "2026-05-10", "2026-08-10", "2026-11-10"];
const invoices = (withholdingCents: number) => [
  ...ISSUED.map((d) => inv(d, "issued", 10_000, { withholding_cents: withholdingCents })),
  inv("2026-03-03", "received", 4_000),
  inv("2026-09-03", "received", 2_000),
];

describe("valores iniciales desde el libro de facturas", () => {
  // 4 facturas de 10.000 € con 1.500 € de retención cada una; gastos de 6.000 €.
  const s = summarize(profile, invoices(150_000), 2026, NOW);

  it("renta: ingresos, gastos, retenciones y 130 con cifras calculadas a mano", () => {
    const v = rentaInitialValues(profile, s);
    expect(v.annualRevenue).toBe(40_000);
    expect(v.annualExpenses).toBe(6_000);
    expect(v.activityWithholdings).toBe(6_000);
    expect(v.age).toBe(40);
    expect(v.descendantsAges).toEqual([4]);
    expect(v.simplifiedDirectEstimation).toBe(true);
    // 130 acumulado: (40.000 - 6.000) x 20 % = 6.800, menos 6.000 de retenciones = 800 en los tres trimestres con cuota
    // (1T: 6.000 x 20 % = 1.200 < 1.500 de retención: sale 0; 2T: 200; 3T: 100; 4T: 500).
    expect(v.modelo130Paid).toBe(800);
  });

  it("la renta que sale con esos valores resta retenciones y 130 y avisa de la DA 67.ª", () => {
    const v = rentaInitialValues(profile, s);
    const r = calculateRentaAutonomo({ ...v, fiscalYear: 2026, region: "madrid" } as never);
    // Retenciones 6.000 + 130 de 800 = 6.800 ya adelantados
    expect(r.result.totalPaidOnAccount).toBe(6800);
    expect(r.warnings.join(" ")).toContain("pendiente de convalidación");
    expect(r.result.resultWithoutDa67).not.toBeNull();
  });

  it("decisiones: IVA de 2026 del libro, régimen y retención", () => {
    const v = decisionsInitialValues(profile, s);
    // IVA repercutido 8.400 (21 % de 40.000), soportado 1.260 (21 % de 6.000)
    expect(v.vatKnown).toBe(true);
    expect(v.vatCollected).toBe(8_400);
    expect(v.vatDeductible).toBe(1_260);
    expect(v.annualRevenue).toBe(40_000);
    expect(v.region).toBe("madrid");
    expect(v.irpfRegime).toBe("directa_simplificada");
    // 6.000 € retenidos sobre 40.000 € al 15 % (6.000 €) = 100 % de la facturación con retención
    expect(v.withholdingShare).toBe(100);
    expect(v.newProfessional).toBe(false);
    const r = calculateDecisions2027(toDecisionsInput(v, "2026-12-01") as never);
    expect(r.result.decisions).toHaveLength(4);
  });

  it("la retención usa el tipo del motor: con alta en 2025 (7 %) y 700 € por factura la parte retenida es el 100 %; al 15 % sería el 47 %", () => {
    const nuevo = { ...profile, activity_start_date: "2025-03-01" };
    const s7 = summarize(nuevo, invoices(70_000), 2026, NOW);
    const v7 = decisionsInitialValues(nuevo, s7);
    expect(v7.newProfessional).toBe(true);
    // 2.800 € retenidos / (40.000 € x 7 %) = 100 %
    expect(v7.withholdingShare).toBe(100);
    const antiguo = { ...profile, activity_start_date: "2020-03-01" };
    const sOld = summarize(antiguo, invoices(70_000), 2026, NOW);
    const vOld = decisionsInitialValues(antiguo, sOld);
    expect(vOld.newProfessional).toBe(false);
    // 2.800 € / (40.000 € x 15 %) = 46,7 % => 47
    expect(vOld.withholdingShare).toBe(47);
  });

  it("actividad exenta de IVA: el IVA anual no aplica", () => {
    const exento = { ...profile, vat_regime: "exento" } as ProfileRow;
    const v = decisionsInitialValues(exento, s);
    expect(v.vatRegime).toBe("exento");
    const r = calculateDecisions2027(toDecisionsInput(v, "2026-12-01") as never);
    expect(r.result.decisions.find((x) => x.id === "iva_anual")!.applicable).toBe("no");
  });

  it("sin facturas conserva los valores de ejemplo, no inventa el IVA y se detecta que no hay libro", () => {
    const empty = summarize(profile, [], 2026, NOW);
    expect(hasLedgerData(empty)).toBe(false);
    expect(hasLedgerData(s)).toBe(true);
    const v = decisionsInitialValues(profile, empty);
    expect(v.vatKnown).toBe(false);
    expect(v.annualRevenue).toBe(60_000);
  });

  it("la actividad iniciada en 2026 acorta los meses de referencia; en módulos se refleja", () => {
    const p2 = { ...profile, activity_start_date: "2026-07-15", irpf_regime: "modulos" };
    const s2 = summarize(p2, invoices(150_000), 2026, NOW);
    const v = decisionsInitialValues(p2, s2);
    expect(v.activityMonthsInReferenceYear).toBe(6);
    expect(v.irpfRegime).toBe("modulos");
    expect(decisionsInitialValues({ ...profile, activity_start_date: "2027-01-10" }, s).startsIn2027).toBe(true);
  });
});
