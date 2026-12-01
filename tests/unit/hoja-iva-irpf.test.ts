/**
 * IRPF e IVA deducibles por separado, bienes de inversión, retenciones por fecha de pago, retenciones en el dinero frente a
 * Hacienda y suma del desplegable «sale de estas facturas» = casilla. Cifras calculadas a mano.
 */
import { buildLedger, calculateModelo111FromInvoices, calculateModelo303, calculateMoneySplit, isInvestmentGood, suggestDeductibility } from "@cuadra/tax-engine";
import { describe, expect, it } from "vitest";
import { toLedgerEntry, vatDeductiblePercent } from "@/lib/ledger-entry";
import { withholdingQuarter } from "@/lib/withholdings";
import { summarize, type InvoiceRow, type ProfileRow } from "@/server/account";
import { buildSheet } from "@/server/presentation";

const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done", reta_base_monthly: 960.78,
};
let n = 0;
function inv(over: Partial<InvoiceRow> & Pick<InvoiceRow, "id" | "direction" | "issue_date" | "base_cents" | "vat_rate">): InvoiceRow {
  n += 1;
  const vat = Math.round((over.base_cents * over.vat_rate) / 100);
  const wh = over.withholding_cents ?? 0;
  return {
    number: null, counterparty_name: `Tercero ${n}`, concept: null, vat_cents: vat, withholding_cents: wh, total_cents: over.base_cents + vat - wh,
    category: null, deductibility: over.direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed",
    series: null, counterparty_tax_id: null, withholding_rate: 0, withholding_kind: null, payment_status: "unknown", due_date: null, payment_date: null, deductible_share_iva: null, ...over,
  };
}
const sum = (refs: { amountCents: number }[]) => refs.reduce((a, r) => a + r.amountCents, 0) / 100;
const now = new Date("2026-11-30T10:00:00Z");

describe("motor: IRPF e IVA por separado", () => {
  it("el libro aplica un % de IVA distinto del de IRPF (vehículo mixto: 0 % IRPF, 50 % IVA)", () => {
    const l = buildLedger({ year: 2026, entries: [{ id: "v", direction: "received", date: "2026-03-01", baseCents: 20_000, vatCents: 4_200, vatRate: 21, withholdingCents: 0, totalCents: 24_200, deductiblePercent: 0, deductibleVatPercent: 50 }] });
    expect(l.received.year).toMatchObject({ deductibleBaseCents: 0, deductibleVatCents: 2_100, deductibleVatBaseCents: 10_000 });
  });
  it("sin porcentaje de IVA propio, el de IVA es el del IRPF", () => {
    const l = buildLedger({ year: 2026, entries: [{ id: "a", direction: "received", date: "2026-03-01", baseCents: 10_000, vatCents: 2_100, vatRate: 21, withholdingCents: 0, totalCents: 12_100, deductiblePercent: 50 }] });
    expect(l.received.year).toMatchObject({ deductibleBaseCents: 5_000, deductibleVatCents: 1_050, deductibleVatBaseCents: 5_000 });
  });
  it("toLedgerEntry: un gasto por revisar no deduce IVA aunque lleve % propio", () => {
    const base = { id: "x", direction: "received" as const, issue_date: "2026-03-01", base_cents: 100, vat_rate: 21, vat_cents: 21, withholding_cents: 0, total_cents: 121, deductible_share: null, deductible_share_iva: 50 };
    expect(vatDeductiblePercent({ ...base, deductibility: "pending_review" })).toBe(0);
    expect(vatDeductiblePercent({ ...base, deductibility: "not_deductible" })).toBe(50);
    expect(toLedgerEntry({ ...base, deductibility: "not_deductible" })).toMatchObject({ deductiblePercent: 0, deductibleVatPercent: 50 });
  });
  it("equipos: ≤ 300 € libertad de amortización; más, amortización (excluido del gasto del trimestre); > 3.005,06 €, bien de inversión", () => {
    expect(suggestDeductibility({ category: "equipos", baseCents: 25_000 })).toMatchObject({ irpfPercentage: 100, ivaPercentage: 100, requiresIndividualConfirmation: true, amortization: false });
    const mid = suggestDeductibility({ category: "equipos", baseCents: 120_000 });
    expect(mid).toMatchObject({ irpfPercentage: null, status: "review", ivaPercentage: 100, amortization: true, investmentGood: false, requiresIndividualConfirmation: true });
    expect(suggestDeductibility({ category: "equipos", baseCents: 400_000 })).toMatchObject({ irpfPercentage: null, amortization: true, investmentGood: true });
    expect(suggestDeductibility({ category: "equipos" })).toMatchObject({ irpfPercentage: null, amortization: true });
    expect(isInvestmentGood("equipos", 300_506)).toBe(false);
    expect(isInvestmentGood("equipos", 300_507)).toBe(true);
    expect(isInvestmentGood("material", 900_000)).toBe(false);
  });
  it("dietas: tope diario del art. 9.A.3.a RIRPF (120 € en 3 días sin pernoctar = 80,01 € → 66,68 %)", () => {
    const over = suggestDeductibility({ category: "dietas", baseCents: 12_000, mealDays: 3 });
    expect(over).toMatchObject({ irpfPercentage: 66.68, ivaPercentage: 66.68, requiresIndividualConfirmation: true });
    expect(over.reason).toContain("26.67");
    expect(suggestDeductibility({ category: "dietas", baseCents: 5_000, mealDays: 3 }).irpfPercentage).toBe(100);
    // Pernoctando: 3 × 53,34 = 160,02 € ≥ 120 €.
    expect(suggestDeductibility({ category: "dietas", baseCents: 12_000, mealDays: 3, mealOvernight: true }).irpfPercentage).toBe(100);
    expect(suggestDeductibility({ category: "dietas" }).caution).toContain("exceso");
  });
  it("teléfono y suministros de la vivienda: IRPF = IVA; el teléfono se revisa uno a uno", () => {
    expect(suggestDeductibility({ category: "telefono" })).toMatchObject({ irpfPercentage: 50, ivaPercentage: 50, requiresIndividualConfirmation: true });
    expect(suggestDeductibility({ category: "suministros_vivienda", homeOfficePercent: 20 })).toMatchObject({ irpfPercentage: 6, ivaPercentage: 6, requiresIndividualConfirmation: false });
  });
  it("303: casilla 30 (base de bienes de inversión) y avisos de negativos, 0 % y compensación", () => {
    const r = calculateModelo303({ fiscalYear: 2026, quarter: 4, sales: [{ base: 1000, rate: 21 }, { base: 500, rate: 0 }], purchases: [{ base: -100, rate: 21 }], investmentBase: 4000, investmentVat: 840, previousCompensation: 50 });
    expect(r.result.boxes).toMatchObject({ "30": 4000, "31": 840, "110": 50, "87": 50 });
    expect(r.warnings.some((w) => w.includes("casillas 14 y 15"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("59 o 60") && w.includes("120") && w.includes("122"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("110") && w.includes("87"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("casilla 30"))).toBe(true);
  });
});

describe("motor: retenciones en el dinero frente a Hacienda", () => {
  const base = { fiscalYear: 2026 as const, collectedToDate: 10_000, paidToDate: 1_000, vatToReserve: 1_500, irpfToReserve: 2_000 };
  it("las retenciones por ingresar son de Hacienda y las ya ingresadas salen del dinero", () => {
    const without = calculateMoneySplit(base);
    const r = calculateMoneySplit({ ...base, withholdingsToReserve: 300, withholdingsSettledToDate: 200 });
    // Dinero: 10.000 − 1.000 − 200 = 8.800. Hacienda: 1.500 + 2.000 + 300 = 3.800. Tuyo: 5.000.
    expect(without.result.cashEstimate).toBe(9_000);
    expect(r.result).toMatchObject({ cashEstimate: 8_800, haciendaTotal: 3_800, withholdings: 300, yours: 5_000 });
    expect(r.breakdown.find((s) => s.ruleId === "SPLIT.RETENCIONES")?.value).toBe(300);
    expect(r.breakdown.find((s) => s.ruleId === "SPLIT.RETENCIONES_INGRESADAS")?.value).toBe(-200);
  });
  it("111 desde facturas avisa cuando alguna no tiene fecha de pago y declara el criterio del art. 78.1", () => {
    const r = calculateModelo111FromInvoices({ fiscalYear: 2026, quarter: 4, professionalsCount: 1, professionalsPaid: 1000, professionalsWithheld: 150, invoicesWithoutPaymentDate: 2 });
    expect(r.warnings.some((w) => w.startsWith("2 facturas no tienen fecha de pago"))).toBe(true);
    expect(r.assumptions.some((a) => a.includes("art. 78.1"))).toBe(true);
  });
});

describe("hoja y panel con gastos de IRPF/IVA distintos, bienes de inversión y fecha de pago", () => {
  const veh = inv({ id: "veh", direction: "received", issue_date: "2026-11-05", base_cents: 20_000, vat_rate: 21, category: "vehiculo", deductibility: "not_deductible", deductible_share_iva: 50 });
  const eq = inv({ id: "eq", direction: "received", issue_date: "2026-11-06", base_cents: 400_000, vat_rate: 21, category: "equipos" });
  const inc = inv({ id: "inc", direction: "issued", issue_date: "2026-11-07", base_cents: 100_000, vat_rate: 21 });
  // 111: pagada en el 4T aunque se facturó en el 3T; otra sin fecha de pago (se asigna por su fecha); una pagada en el 2T (ya vencida); una sin pagar.
  const pPaidLater = inv({ id: "p1", direction: "received", issue_date: "2026-09-28", payment_date: "2026-10-05", payment_status: "paid", base_cents: 100_000, vat_rate: 21, withholding_cents: 15_000, withholding_rate: 15, withholding_kind: "profesional", counterparty_tax_id: "B1" });
  const pNoDate = inv({ id: "p2", direction: "received", issue_date: "2026-11-20", base_cents: 50_000, vat_rate: 21, withholding_cents: 7_500, withholding_rate: 15, withholding_kind: "profesional", counterparty_tax_id: "B2" });
  const pQ2 = inv({ id: "p3", direction: "received", issue_date: "2026-04-10", payment_date: "2026-04-12", payment_status: "paid", base_cents: 20_000, vat_rate: 21, withholding_cents: 3_000, withholding_rate: 15, withholding_kind: "profesional", counterparty_tax_id: "B3" });
  const pUnpaid = inv({ id: "p4", direction: "received", issue_date: "2026-11-25", payment_status: "pending", base_cents: 10_000, vat_rate: 21, withholding_cents: 1_500, withholding_rate: 15, withholding_kind: "profesional", counterparty_tax_id: "B4" });
  const invoices = [veh, eq, inc, pPaidLater, pNoDate, pQ2, pUnpaid];
  const s = summarize(profile, invoices, 2026, now);
  const ctx = (q: 1 | 2 | 3 | 4 = 4) => ({ profile, invoices, year: 2026 as const, quarter: q, summary: s });
  const sheet303 = buildSheet("303", ctx());
  const by = (sh: ReturnType<typeof buildSheet>, c: string) => sh.boxes.find((b) => b.casilla === c)!;

  it("303: el IVA del vehículo entra al 50 % (casillas 28/29) y el equipo de más de 3.005,06 € va a las 30/31", () => {
    // 4T: vehículo base 200 → 100 (28), cuota 42 → 21 (29); profesionales p2 (500, 105) y p4 (100, 21). Equipo: base 4.000 (30), cuota 840 (31).
    // 28 = 100 + 500 + 100 = 700; 29 = 21 + 105 + 21 = 147; total a deducir 147 + 840 = 987; devengado 210 → −777.
    expect(by(sheet303, "28").value).toBe(700);
    expect(by(sheet303, "29").value).toBe(147);
    expect(by(sheet303, "30").value).toBe(4000);
    expect(by(sheet303, "31").value).toBe(840);
    expect(by(sheet303, "45").value).toBe(987);
    expect(by(sheet303, "46").value).toBe(-777);
  });
  it("la suma del desplegable de facturas es igual a la casilla (28, 29, 30, 31, 45, 27 y 07)", () => {
    for (const c of ["28", "29", "30", "31", "45", "27", "07", "09"]) {
      const b = by(sheet303, c);
      expect(sum(b.invoices), `casilla ${c}`).toBe(b.value);
    }
    expect(by(sheet303, "29").invoices[0]).toMatchObject({ id: "veh", amountCents: 2_100, fullAmountCents: 4_200 });
  });
  it("130: el vehículo de uso mixto no cuenta en el IRPF y el equipo se cuenta entero (con aviso de amortización); suma = casilla", () => {
    const sheet = buildSheet("130", ctx());
    // Gastos del IRPF: equipo 4.000 + profesionales 1.000 + 500 + 200 + 100 = 5.800 (el vehículo, 0 %).
    expect(by(sheet, "02").value).toBe(5800);
    expect(sum(by(sheet, "02").invoices)).toBe(by(sheet, "02").value);
    expect(by(sheet, "02").invoices.some((i) => i.id === "veh")).toBe(false);
    expect(sheet.warnings.some((w) => w.includes("equipo de más de 300 €"))).toBe(true);
    expect(sum(by(sheet, "01").invoices)).toBe(by(sheet, "01").value);
  });
  it("111: la retención va al trimestre de la fecha de pago; sin fecha usa la de la factura (con aviso); las impagadas no cuentan", () => {
    const q4 = withholdingQuarter("111", invoices, 2026, 4);
    expect(q4.list.map((i) => i.id).sort()).toEqual(["p1", "p2"]);
    expect(q4.withoutPaymentDate).toBe(1);
    expect(q4.unpaidExcluded).toBe(1);
    expect(withholdingQuarter("111", invoices, 2026, 3).list).toEqual([]);
    expect(withholdingQuarter("111", invoices, 2026, 2).list.map((i) => i.id)).toEqual(["p3"]);
    const sheet = buildSheet("111", ctx());
    // 4T: bases 1.000 + 500 = 1.500; retención 150 + 75 = 225; dos perceptores.
    expect([by(sheet, "07").value, by(sheet, "08").value, by(sheet, "09").value, by(sheet, "30").value]).toEqual([2, 1500, 225, 225]);
    expect(sum(by(sheet, "08").invoices)).toBe(1500);
    expect(sum(by(sheet, "09").invoices)).toBe(225);
    expect(sheet.warnings.some((w) => w.includes("no tiene fecha de pago"))).toBe(true);
    expect(sheet.warnings.some((w) => w.includes("pendiente de pago"))).toBe(true);
    expect(sheet.assumptions.some((a) => a.includes("art. 78.1"))).toBe(true);
    expect(by(sheet, "08").invoices.find((i) => i.id === "p1")?.note).toContain("Pagada el 05/10/2026");
  });
  it("panel: las retenciones del 111 de este trimestre (225 €) son de Hacienda y las del 2T ya vencido (30 €) salen del dinero", () => {
    const r = s.moneySplit;
    expect(r.result.withholdings).toBe(225);
    expect(r.breakdown.find((x) => x.ruleId === "SPLIT.RETENCIONES_INGRESADAS")?.value).toBe(-30);
    expect(r.result.haciendaTotal).toBeGreaterThanOrEqual(225);
  });
});
