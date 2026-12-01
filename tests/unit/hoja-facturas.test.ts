/**
 * Hoja de presentación (303, 130, 111, 115), panel con IVA de facturas no cobradas, importes de factura con retención,
 * entrada del formulario y filtros. Cifras calculadas a mano (ver comentarios).
 */
import { summarizeWithholdingInvoices } from "@cuadra/tax-engine";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MoneyVsTaxPanel } from "@/components/app/MoneyVsTaxPanel";
import { SheetTable } from "@/components/app/SheetTable";
import { InvoiceInput } from "@/lib/invoice-input";
import { filterInvoices } from "@/lib/invoice-filter";
import { buildInvoiceRow, invoiceAmounts } from "@/lib/invoice-row";
import { copyText, isSheetModel } from "@/lib/presentation-sheet";
import { summarize, type InvoiceRow, type ProfileRow } from "@/server/account";
import { buildSheet } from "@/server/presentation";

const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: true, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done", reta_base_monthly: 960.78,
};

let n = 0;
function inv(over: Partial<InvoiceRow> & Pick<InvoiceRow, "direction" | "issue_date" | "base_cents" | "vat_rate">): InvoiceRow {
  n += 1;
  const vat = Math.round((over.base_cents * over.vat_rate) / 100);
  const wh = over.withholding_cents ?? 0;
  return {
    id: `id-${n}`, number: null, counterparty_name: `Tercero ${n}`, concept: null, vat_cents: vat, withholding_cents: wh, total_cents: over.base_cents + vat - wh,
    category: null, deductibility: over.direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed",
    series: null, counterparty_tax_id: null, withholding_rate: 0, withholding_kind: null, payment_status: "unknown", due_date: null, ...over,
  };
}

const issuedPaid = inv({ id: "i1", direction: "issued", issue_date: "2026-10-05", base_cents: 100_000, vat_rate: 21, payment_status: "paid", series: "A", number: "001" });
const issuedPending = inv({ id: "i2", direction: "issued", issue_date: "2026-10-20", base_cents: 50_000, vat_rate: 10, payment_status: "pending", due_date: "2026-11-15", series: "A", number: "002" });
const issuedPending2 = inv({ id: "i3", direction: "issued", issue_date: "2026-10-25", base_cents: 20_000, vat_rate: 4, payment_status: "pending", series: "A", number: "003" });
const e1 = inv({ id: "e1", direction: "received", issue_date: "2026-11-02", base_cents: 40_000, vat_rate: 21 });
const e2 = inv({ id: "e2", direction: "received", issue_date: "2026-11-03", base_cents: 10_000, vat_rate: 21, deductibility: "partial", deductible_share: 50 });
const p1 = inv({ id: "p1", direction: "received", issue_date: "2026-11-10", base_cents: 100_000, vat_rate: 21, withholding_cents: 15_000, withholding_rate: 15, withholding_kind: "profesional", counterparty_tax_id: "B123", counterparty_name: "Ana Pérez" });
const p2 = inv({ id: "p2", direction: "received", issue_date: "2026-11-11", base_cents: 20_000, vat_rate: 21, withholding_cents: 3_000, withholding_rate: 15, withholding_kind: "profesional", counterparty_tax_id: "b123", counterparty_name: "Ana Pérez" });
const r1 = inv({ id: "r1", direction: "received", issue_date: "2026-11-12", base_cents: 80_000, vat_rate: 21, withholding_cents: 15_200, withholding_rate: 19, withholding_kind: "alquiler", counterparty_tax_id: "A999" });
const invoices = [issuedPaid, issuedPending, issuedPending2, e1, e2, p1, p2, r1];
const now = new Date("2026-11-30T10:00:00Z");
const s = summarize(profile, invoices, 2026, now);
const ctx = (quarter: 1 | 2 | 3 | 4 = 4) => ({ profile, invoices, year: 2026 as const, quarter, summary: s });

describe("hoja del modelo 303", () => {
  const sheet = buildSheet("303", ctx());
  const by = (c: string) => sheet.boxes.find((b) => b.casilla === c)!;
  it("las casillas salen del motor: devengado 4/10/21 %, soportado deducible y resultado", () => {
    // Devengado: 21 % de 1.000 = 210; 10 % de 500 = 50; 4 % de 200 = 8 → 268.
    // Soportado (parte deducible): e1 400 → 84; e2 50 % de 100 = 50 → 10,50; p1 1.000 → 210; p2 200 → 42; r1 800 → 168 → base 2.450, cuota 514,50.
    expect(by("07").value).toBe(1000);
    expect(by("09").value).toBe(210);
    expect(by("04").value).toBe(500);
    expect(by("06").value).toBe(50);
    expect(by("01").value).toBe(200);
    expect(by("03").value).toBe(8);
    expect(by("27").value).toBe(268);
    expect(by("28").value).toBe(2450);
    expect(by("29").value).toBe(514.5);
    expect(by("45").value).toBe(514.5);
    // 268 − 514,50 = −246,50: a compensar.
    expect(by("46").value).toBe(-246.5);
    expect(by("71").value).toBe(-246.5);
    expect(sheet.result).toEqual({ label: "A compensar", amount: 246.5 });
    expect(sheet.boxes.some((b) => b.casilla === "31")).toBe(false);
  });
  it("cada casilla con facturas dice cuántas y cuáles (sale de estas N facturas)", () => {
    expect(by("07").invoiceCount).toBe(1);
    expect(by("07").invoices[0]).toMatchObject({ id: "i1", amountCents: 100_000, number: "A · 001" });
    expect(by("27").invoiceCount).toBe(3);
    expect(by("28").invoiceCount).toBe(5);
    expect(by("29").invoices.find((i) => i.id === "e2")).toMatchObject({ amountCents: 1_050, fullAmountCents: 2_100, note: "IVA deducible 50 %" });
    expect(by("46").invoiceCount).toBe(0);
  });
  it("el texto para copiar usa coma decimal y no lleva separador de miles", () => {
    expect(by("28").copy).toBe("2450,00");
    expect(by("29").copy).toBe("514,50");
    expect(by("02") ?? by("08")).toBeTruthy();
    expect(by("08").copy).toBe("21");
    expect(copyText(1234567.8, "money")).toBe("1234567,80");
    expect(copyText(4, "percent")).toBe("4");
    expect(copyText(7.6, "percent")).toBe("7,6");
    expect(copyText(3, "count")).toBe("3");
  });
  it("trae el enlace a la Sede, los pasos y la versión del motor", () => {
    expect(sheet.links[0].url).toBe("https://sede.agenciatributaria.gob.es/Sede/procedimientoini/G414.shtml");
    expect(sheet.steps.length).toBeGreaterThanOrEqual(4);
    expect(sheet.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });
  it("un trimestre sin facturas no inventa tipos: solo las casillas generales", () => {
    const q1 = buildSheet("303", ctx(1));
    expect(q1.boxes.some((b) => b.casilla === "07")).toBe(false);
    expect(q1.boxes.find((b) => b.casilla === "27")!.value).toBe(0);
  });
});

describe("hoja del modelo 130", () => {
  it("acumulado del año: ingresos 1.700, gastos deducibles 2.450, resultado 0", () => {
    const sheet = buildSheet("130", ctx());
    const by = (c: string) => sheet.boxes.find((b) => b.casilla === c)!;
    expect(by("01").value).toBe(1700);
    expect(by("01").invoiceCount).toBe(3);
    expect(by("02").value).toBe(2450);
    expect(by("02").invoiceCount).toBe(5);
    expect(by("03").value).toBe(-750);
    expect(by("04").value).toBe(0);
    expect(sheet.result).toEqual({ label: "A ingresar", amount: 0 });
  });
  it("en módulos no hay hoja del 130", () => {
    const m = buildSheet("130", { ...ctx(), profile: { ...profile, irpf_regime: "modulos" } });
    expect(m.notApplicable).toMatch(/131/);
    expect(m.boxes).toEqual([]);
  });
});

describe("hojas de los modelos 111 y 115 desde facturas con retención", () => {
  it("111: dos facturas del mismo profesional (mismo NIF) = 1 perceptor, base 1.200, retención 180", () => {
    const sheet = buildSheet("111", ctx());
    const by = (c: string) => sheet.boxes.find((b) => b.casilla === c)!;
    expect(by("07").value).toBe(1);
    expect(by("08").value).toBe(1200);
    expect(by("09").value).toBe(180);
    expect(by("28").value).toBe(180);
    expect(by("30").value).toBe(180);
    expect(by("08").invoiceCount).toBe(2);
    expect(by("09").invoices.map((i) => i.note)).toEqual(["Retención 15 %", "Retención 15 %"]);
    expect(sheet.result).toEqual({ label: "A ingresar", amount: 180 });
    expect(sheet.dueDate).toMatch(/^2027-01-/);
    expect(sheet.boxes.some((b) => b.casilla === "01")).toBe(false);
  });
  it("111 con nóminas: muestra las casillas 01 a 03 y avisa de que no salen de facturas", () => {
    const sheet = buildSheet("111", { ...ctx(), profile: { ...profile, has_employees: true } });
    expect(sheet.boxes.map((b) => b.casilla).slice(0, 3)).toEqual(["01", "02", "03"]);
    expect(sheet.warnings.some((w) => w.includes("nóminas"))).toBe(true);
  });
  it("115: base 800 y retención 152 (19 %) de un arrendador", () => {
    const sheet = buildSheet("115", ctx());
    const by = (c: string) => sheet.boxes.find((b) => b.casilla === c)!;
    expect([by("01").value, by("02").value, by("03").value, by("05").value]).toEqual([1, 800, 152, 152]);
    expect(sheet.result?.amount).toBe(152);
  });
  it("sin facturas con retención avisa de cómo registrarla y da 0", () => {
    const sheet = buildSheet("115", ctx(2));
    expect(sheet.result?.amount).toBe(0);
    expect(sheet.warnings.some((w) => w.includes("alquilas un local"))).toBe(true);
  });
  it("las facturas de otro modelo, anuladas o sin retención no cuentan", () => {
    const voided = { ...p1, id: "pv", status: "void" };
    const noKind = { ...p2, id: "pn", withholding_kind: null };
    const sheet = buildSheet("111", { ...ctx(), invoices: [voided, noKind, r1] });
    expect(sheet.boxes.find((b) => b.casilla === "09")!.value).toBe(0);
  });
  it("summarizeWithholdingInvoices cuenta perceptores por NIF sin espacios ni mayúsculas, o por nombre", () => {
    const t = summarizeWithholdingInvoices([
      { id: "1", taxId: "b 123", name: "X", baseCents: 10_001, withheldCents: 1_500, rate: 15 },
      { id: "2", taxId: "B123", name: "Y", baseCents: 20_002, withheldCents: 3_000, rate: 15 },
      { id: "3", taxId: null, name: "Pepe  López", baseCents: 1, withheldCents: 0, rate: 7 },
      { id: "4", taxId: null, name: "pepe lópez", baseCents: 1, withheldCents: 0, rate: 7 },
      { id: "5", baseCents: 1, withheldCents: 0, rate: 0 },
    ]);
    expect(t).toMatchObject({ payees: 3, baseCents: 30_006, withheldCents: 4_500, ratesSeen: [0, 7, 15] });
    expect(t.baseEur).toBe(300.06);
  });
});

describe("tabla de casillas (render)", () => {
  const html = renderToStaticMarkup(createElement(SheetTable, { model: "303", boxes: buildSheet("303", ctx()).boxes }));
  it("tiene caption, cabeceras con scope, botón de copiar con el valor y el desplegable de facturas", () => {
    expect(html).toContain("<caption");
    expect(html).toContain('scope="col"');
    expect(html).toContain('scope="row"');
    expect(html).toContain('data-copy="514,50"');
    expect(html).toContain("Sale de estas 5 facturas");
    expect(html).toContain("Sale de esta factura");
    expect(html).toContain('href="/app/facturas/e2');
  });
  it("sin scripts ni manejadores en línea (CSP con nonce)", () => {
    expect(html).not.toMatch(/<script|onclick=|onclick"|javascript:/i);
  });
  it("isSheetModel solo acepta los cuatro modelos", () => {
    expect(["303", "130", "111", "115"].every((m) => isSheetModel(m))).toBe(true);
    expect(isSheetModel("390")).toBe(false);
    expect(isSheetModel("../x")).toBe(false);
  });
});

describe("panel: IVA de facturas aún no cobradas", () => {
  // Cobradas todas (misma historia): el dinero estimado es mayor exactamente en lo pendiente.
  const allPaid = summarize(profile, invoices.map((i) => (i.payment_status === "pending" ? { ...i, payment_status: "paid" as const } : i)), 2026, now);
  it("separa el IVA de lo pendiente (5.800 céntimos = 58 €) y resta lo pendiente (758 €) del dinero estimado", () => {
    const r = s.moneySplit.result;
    // Pendientes: i2 (550 € con IVA, IVA 50 €) + i3 (208 € con IVA, IVA 8 €).
    expect(r.pendingCollection).toBe(758);
    expect(r.unpaidVat).toBe(58);
    expect(allPaid.moneySplit.result.unpaidVat).toBe(0);
    expect(Math.round((allPaid.moneySplit.result.cashEstimate - r.cashEstimate) * 100) / 100).toBe(758);
    // El IVA que es de Hacienda no cambia por no haber cobrado.
    expect(r.vat).toBe(allPaid.moneySplit.result.vat);
  });
  it("detecta la vencida: i2 vence el 15/11 y hoy es 30/11 (15 días)", () => {
    expect(s.receivables).toMatchObject({ pendingCount: 2, overdueCount: 1, overdueIds: ["i2"] });
    expect(s.receivables.overdueDays.i2).toBe(15);
  });
  const panel = (sum: typeof s) => renderToStaticMarkup(createElement(MoneyVsTaxPanel, { split: sum.moneySplit, upcoming: sum.upcoming, regularization: sum.retaRegularization, retaBaseMissing: false, socialSecurityMonthlyFee: sum.socialSecurityMonthlyFee, empty: false, receivables: sum.receivables }));
  it("el panel lo enseña con título, importe, explicación del devengo y enlace al filtro", () => {
    const html = panel(s);
    expect(html).toContain("IVA de facturas aún no cobradas");
    expect(html).toContain("58,00");
    expect(html).toContain("criterio de devengo");
    expect(html).toContain("1 está vencida");
    expect(html).toMatch(/href="\/app\/facturas\/?\?filtro=pendientes"/);
  });
  it("sin facturas pendientes no aparece el bloque", () => {
    expect(panel(allPaid)).not.toContain("IVA de facturas aún no cobradas");
  });
});

describe("importes de una factura con retención practicada", () => {
  it("un gasto con retención del 15 % a un profesional: total = base + IVA − retención", () => {
    expect(invoiceAmounts({ direction: "received", base_cents: 100_000, vat_rate: 21, withholding_rate: 15, withholding_kind: "profesional" })).toEqual({ base: 100_000, vat: 21_000, wh: 15_000, withholdingRate: 15, total: 106_000 });
  });
  it("sin indicar el modelo, la retención de un gasto se ignora (como hasta ahora)", () => {
    expect(invoiceAmounts({ direction: "received", base_cents: 100_000, vat_rate: 21, withholding_rate: 15, withholding_kind: null })).toMatchObject({ wh: 0, total: 121_000, withholdingRate: 0 });
  });
  it("buildInvoiceRow: gasto con retención guarda la clase; emitida guarda cobro, vencimiento y serie", () => {
    const row = buildInvoiceRow("u", { direction: "received", issue_date: "2026-01-01", number: null, counterparty_name: null, counterparty_tax_id: null, concept: null, base_cents: 80_000, vat_rate: 21, withholding_rate: 19, withholding_kind: "alquiler", category: "alquiler", deductibility: "deductible", deductible_share: null });
    expect(row).toMatchObject({ withholding_cents: 15_200, withholding_kind: "alquiler", total_cents: 81_600 });
    const out = buildInvoiceRow("u", { direction: "issued", issue_date: "2026-01-01", number: "7", series: "A", counterparty_name: null, counterparty_tax_id: null, concept: null, base_cents: 1_000, vat_rate: 21, withholding_rate: 0, category: null, deductibility: "not_applicable", deductible_share: null, payment_status: "pending", due_date: "2026-02-01" });
    expect(out).toMatchObject({ series: "A", payment_status: "pending", due_date: "2026-02-01" });
    expect(out).not.toHaveProperty("withholding_kind");
  });
  it("sin los campos nuevos la fila es la de siempre (importador)", () => {
    const row = buildInvoiceRow("u", { direction: "issued", issue_date: "2026-01-01", number: "7", counterparty_name: null, counterparty_tax_id: null, concept: null, base_cents: 1_000, vat_rate: 21, withholding_rate: 15, category: null, deductibility: "not_applicable", deductible_share: null });
    expect(Object.keys(row)).not.toEqual(expect.arrayContaining(["series", "due_date", "payment_status", "withholding_kind"]));
    expect(row.withholding_cents).toBe(150);
  });
});

describe("entrada del formulario de factura", () => {
  const base = { direction: "received", issue_date: "2026-03-01", base: "1.000,00", vat_rate: "21", withholding_rate: "0" };
  it("una retención de un gasto exige decir el modelo y el tipo correcto", () => {
    expect(InvoiceInput.safeParse({ ...base, withholding_rate: "15" }).error?.issues[0].path).toEqual(["withholding_kind"]);
    expect(InvoiceInput.safeParse({ ...base, withholding_rate: "15", withholding_kind: "profesional" }).success).toBe(true);
    expect(InvoiceInput.safeParse({ ...base, withholding_rate: "15", withholding_kind: "alquiler" }).error?.issues[0].path).toEqual(["withholding_rate"]);
    expect(InvoiceInput.safeParse({ ...base, withholding_rate: "19", withholding_kind: "profesional" }).success).toBe(false);
    expect(InvoiceInput.safeParse({ ...base, withholding_rate: "19", withholding_kind: "alquiler" }).success).toBe(true);
  });
  it("uso mixto: porcentaje obligatorio, con decimales", () => {
    expect(InvoiceInput.safeParse({ ...base, deductibility: "partial" }).error?.issues[0].path).toEqual(["deductible_share"]);
    const ok = InvoiceInput.safeParse({ ...base, deductibility: "partial", deductible_share: "4.5" });
    expect(ok.success && ok.data.deductible_share).toBe(4.5);
    expect(InvoiceInput.safeParse({ ...base, deductibility: "partial", deductible_share: "100" }).success).toBe(false);
  });
  it("el vencimiento no puede ser anterior a la factura", () => {
    expect(InvoiceInput.safeParse({ ...base, direction: "issued", due_date: "2026-02-01" }).error?.issues[0].path).toEqual(["due_date"]);
    expect(InvoiceInput.safeParse({ ...base, direction: "issued", due_date: "2026-04-01", payment_status: "pending" }).success).toBe(true);
  });
});

describe("filtros de ingresos y gastos", () => {
  it("«pendientes» recoge las emitidas por cobrar; las anuladas solo salen con «anuladas»", () => {
    const voided = { ...e1, id: "v", status: "void" };
    const all = [...invoices, voided];
    expect(filterInvoices(all, { filtro: "pendientes" }).map((i) => i.id)).toEqual(["i2", "i3"]);
    expect(filterInvoices(all, {}).some((i) => i.id === "v")).toBe(false);
    expect(filterInvoices(all, { filtro: "anuladas" }).map((i) => i.id)).toEqual(["v"]);
  });
  it("la búsqueda encuentra por serie y número", () => {
    expect(filterInvoices(invoices, { q: "A 002" }).map((i) => i.id)).toEqual(["i2"]);
    expect(filterInvoices(invoices, { q: "002" }).map((i) => i.id)).toEqual(["i2"]);
  });
});
