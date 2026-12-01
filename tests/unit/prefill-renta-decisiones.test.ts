import { calculateDecisions2027, calculateRentaAutonomo } from "@cuadra/tax-engine";
import { describe, expect, it } from "vitest";
import { toDecisionsInput } from "@/content/decisiones-2027";
import { summarize, type InvoiceRow, type ProfileRow } from "@/server/account";
import { decisionsInitialValues, rentaInitialValues } from "@/server/prefill";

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
const invoices = [
  ...["2026-02-10", "2026-05-10", "2026-08-10", "2026-11-10"].map((d) => inv(d, "issued", 10_000, { withholding_cents: 150_000 })),
  inv("2026-03-03", "received", 4_000),
  inv("2026-09-03", "received", 2_000),
];

describe("valores iniciales desde el libro de facturas", () => {
  const s = summarize(profile, invoices, 2026, NOW);

  it("renta: ingresos, gastos, retenciones y 130 salen del libro", () => {
    const v = rentaInitialValues(profile, s);
    expect(v.annualRevenue).toBe(40_000);
    expect(v.annualExpenses).toBe(6_000);
    // 4 facturas con 1.500 € de retención cada una
    expect(v.activityWithholdings).toBe(6_000);
    expect(v.age).toBe(40);
    expect(v.descendantsAges).toEqual([4]);
    expect(v.simplifiedDirectEstimation).toBe(true);
    expect(v.modelo130Paid).toBe([...s.m130ByQuarter.values()].reduce((a, r) => a + r.result.amountToPay, 0));
  });

  it("la estimación de renta con esos valores no da error y descuenta lo adelantado", () => {
    const v = rentaInitialValues(profile, s);
    const r = calculateRentaAutonomo({ ...v, fiscalYear: 2026, region: "madrid" } as never);
    expect(r.result.totalPaidOnAccount).toBeCloseTo(Number(v.activityWithholdings) + Number(v.modelo130Paid), 2);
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
    // 6.000 € retenidos sobre 40.000 € al 15 % = 100 % de la facturación con retención
    expect(v.withholdingShare).toBe(100);
    const r = calculateDecisions2027(toDecisionsInput(v, "2026-12-01") as never);
    expect(r.result.decisions).toHaveLength(4);
  });

  it("sin facturas conserva los valores de ejemplo y no inventa el IVA", () => {
    const empty = summarize(profile, [], 2026, NOW);
    const v = decisionsInitialValues(profile, empty);
    expect(v.vatKnown).toBe(false);
    expect(v.annualRevenue).toBe(60_000);
  });

  it("la actividad iniciada en 2026 acorta los meses de referencia; en módulos se refleja", () => {
    const s2 = summarize({ ...profile, activity_start_date: "2026-07-15", irpf_regime: "modulos" }, invoices, 2026, NOW);
    const v = decisionsInitialValues({ ...profile, activity_start_date: "2026-07-15", irpf_regime: "modulos" }, s2);
    expect(v.activityMonthsInReferenceYear).toBe(6);
    expect(v.irpfRegime).toBe("modulos");
    expect(decisionsInitialValues({ ...profile, activity_start_date: "2027-01-10" }, s).startsIn2027).toBe(true);
  });
});
