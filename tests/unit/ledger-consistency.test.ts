import { buildLedger } from "@cuadra/tax-engine";
import { describe, expect, it } from "vitest";
import { toLedgerEntry } from "@/lib/ledger-entry";
import { summarize, type InvoiceRow, type ProfileRow } from "@/server/account";

/**
 * Una sola fuente de verdad: el libro registro (buildLedger) alimenta el 130 y el 303 del panel.
 * Estas pruebas fijan que las casillas coinciden al céntimo con los totales del libro.
 */
const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done",
};
const NOW = new Date("2026-11-30T10:00:00Z"); // 4T de 2026

let n = 0;
const inv = (over: Partial<InvoiceRow>): InvoiceRow => ({
  id: `00000000-0000-4000-8000-${String(n++).padStart(12, "0")}`, direction: "issued", number: null, issue_date: "2026-11-10",
  counterparty_name: null, concept: null, base_cents: 0, vat_rate: 21, vat_cents: 0, withholding_cents: 0, total_cents: 0,
  category: null, deductibility: "not_applicable", deductible_share: null, status: "confirmed", ...over,
});
const vatOf = (base: number, rate: number) => Math.round((base * rate) / 100);
const issued = (base: number, rate = 21, over: Partial<InvoiceRow> = {}) => inv({ base_cents: base, vat_rate: rate, vat_cents: vatOf(base, rate), total_cents: base + vatOf(base, rate), ...over });
const received = (base: number, rate = 21, over: Partial<InvoiceRow> = {}) => inv({ direction: "received", deductibility: "deductible", base_cents: base, vat_rate: rate, vat_cents: vatOf(base, rate), total_cents: base + vatOf(base, rate), ...over });

const ledgerOf = (invoices: InvoiceRow[]) => buildLedger({ year: 2026, entries: invoices.filter((i) => i.status === "confirmed").map(toLedgerEntry) });
/** Libro solo con los tipos que el 303 recoge (21, 10, 4 y 0 % sin cuota): lo que alimenta el 303 del panel. */
const recognised = (i: InvoiceRow) => [21, 10, 4].includes(i.vat_rate) || (i.vat_rate === 0 && i.vat_cents === 0);
const ledger303Of = (invoices: InvoiceRow[]) => ledgerOf(invoices.filter(recognised));
const step = (calc: { breakdown: { ruleId: string; value: number | string }[] }, id: string) => Number(calc.breakdown.find((s) => s.ruleId === id)!.value);

describe("el panel (130 y 303) parte de los totales del libro registro", () => {
  it("3 facturas de 12,35 € al 21 %: la casilla 27 es la suma de cuotas registradas (7,77), no tipo × base (7,78)", () => {
    const list = [issued(1235), issued(1235), issued(1235)];
    const s = summarize(profile, list, 2026, NOW);
    const ledger = ledgerOf(list);
    expect(ledger.issued.quarters[4].vatCents).toBe(777);
    expect(s.modelo303.result.totalOutputVat).toBe(7.77);
  });

  it("2 gastos de 33,33 € al 50 %: el 130 deduce lo mismo que el libro (33,34 €), no 33,33", () => {
    const list = [issued(1_000_000), received(3333, 21, { deductibility: "partial", deductible_share: 50 }), received(3333, 21, { deductibility: "partial", deductible_share: 50 })];
    const s = summarize(profile, list, 2026, NOW);
    expect(ledgerOf(list).received.quarters[4].deductibleBaseCents).toBe(3334);
    expect(step(s.modelo130!, "M130.C02")).toBe(33.34);
    expect(s.expensesYtd).toBe(33.34);
  });

  it("el IVA soportado deducible del 303 es el del libro (cuota deducible por factura)", () => {
    const list = [issued(10_000), received(3333, 21, { deductibility: "partial", deductible_share: 50 }), received(3333, 21, { deductibility: "partial", deductible_share: 50 })];
    const s = summarize(profile, list, 2026, NOW);
    expect(s.modelo303.result.totalInputVat).toBe(ledgerOf(list).received.quarters[4].deductibleVatCents / 100);
  });

  it("un tipo no reconocido (5 %) se queda en el libro y en el 130, pero se excluye del 303 con aviso", () => {
    const list = [issued(10_000, 21), issued(10_000, 5)];
    const s = summarize(profile, list, 2026, NOW);
    expect(ledgerOf(list).issued.quarters[4].vatCents).toBe(2_600); // el libro conserva el tipo real y su cuota
    expect(s.modelo303.result.totalOutputVat).toBe(21); // el 303 solo recoge el 21 %
    expect(s.modelo303.result.outputVatByRate.map((g) => g.rate)).toEqual([21]);
    expect(s.incomeYtd).toBe(200); // el ingreso sí cuenta para el 130
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toMatch(/1 factura tiene un tipo de IVA no reconocido \(5 %\)/);
  });

  it("una factura al 0 % con cuota no se cuela en el 303 ni lo rompe: se excluye y se avisa", () => {
    const list = [issued(10_000, 21), issued(10_000, 0, { vat_cents: 500, total_cents: 10_500 })];
    const s = summarize(profile, list, 2026, NOW);
    expect(s.modelo303.result.totalOutputVat).toBe(21);
    expect(s.warnings.join(" ")).toContain("0 % con cuota");
  });

  it("sin datos problemáticos no hay avisos", () => {
    expect(summarize(profile, [issued(10_000), received(1_000)], 2026, NOW).warnings).toEqual([]);
  });

  it("una fila fuera de rango (importe > 100 M€ o fecha corrupta) se omite con aviso: no hay error 500", () => {
    const list = [issued(10_000), issued(2e10, 21, { vat_cents: 0, total_cents: 0 }), issued(10_000, 21, { issue_date: "2026-13-45" })];
    let s!: ReturnType<typeof summarize>;
    expect(() => (s = summarize(profile, list, 2026, NOW))).not.toThrow();
    expect(s.incomeYtd).toBe(100);
    expect(s.warnings[0]).toMatch(/2 facturas tienen importes o fechas fuera de rango/);
  });

  it("9 M€ de ingresos: el 130 usa la cifra real (casilla 01 = 9.000.000) y solo la reserva se acota, con aviso", () => {
    const list = [issued(900_000_000, 21, { vat_cents: 0, total_cents: 900_000_000 })]; // 9 M€
    let s!: ReturnType<typeof summarize>;
    expect(() => (s = summarize(profile, list, 2026, NOW))).not.toThrow();
    expect(step(s.modelo130!, "M130.C01")).toBe(9_000_000);
    expect(s.incomeYtd).toBe(9_000_000);
    expect(s.warnings.join(" ")).toContain("8 millones");
    expect(s.warnings.join(" ")).toContain("el 130 y el 303 usan tus cifras reales");
  });

  it("por encima de 100 M€ acumulados el 130 se acota con aviso en lugar de romper el panel", () => {
    const big = Array.from({ length: 3 }, () => issued(9_000_000_000, 21, { vat_cents: 0, total_cents: 9_000_000_000 })); // 3 × 90 M€
    let s!: ReturnType<typeof summarize>;
    expect(() => (s = summarize(profile, big, 2026, NOW))).not.toThrow();
    expect(step(s.modelo130!, "M130.C01")).toBe(100_000_000);
    expect(s.warnings.join(" ")).toContain("100 millones");
  });

  it("gastos pendientes de revisar o no deducibles no entran ni en el 130 ni en el 303", () => {
    const list = [issued(100_000), received(5_000, 21, { deductibility: "pending_review" }), received(5_000, 21, { deductibility: "not_deductible" })];
    const s = summarize(profile, list, 2026, NOW);
    expect(s.expensesYtd).toBe(0);
    expect(s.modelo303.result.totalInputVat).toBe(0);
  });

  it("borradores y anuladas no cuentan en ninguna parte", () => {
    const list = [issued(10_000), issued(99_999, 21, { status: "draft" }), issued(88_888, 21, { status: "void" })];
    const s = summarize(profile, list, 2026, NOW);
    expect(s.incomeYtd).toBe(100);
    expect(s.modelo303.result.totalOutputVat).toBe(21);
  });

  it("propiedad: con facturas variadas, 303 y 130 coinciden con los totales del libro en cada trimestre", () => {
    let seed = 12345;
    const rnd = (max: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % max;
    };
    const rates = [21, 10, 4, 0, 5];
    const dates = ["2026-01-15", "2026-02-28", "2026-04-01", "2026-06-30", "2026-07-07", "2026-09-30", "2026-10-01", "2026-12-31"];
    const list: InvoiceRow[] = [];
    for (let k = 0; k < 250; k++) {
      const base = 100 + rnd(500_000);
      const rate = rates[rnd(rates.length)];
      const date = dates[rnd(dates.length)];
      if (rnd(2) === 0) list.push(issued(base, rate, { issue_date: date, withholding_cents: rnd(3) === 0 ? Math.round(base * 0.15) : 0 }));
      else {
        const kind = rnd(4);
        list.push(received(base, rate, { issue_date: date, deductibility: kind === 0 ? "partial" : kind === 1 ? "pending_review" : "deductible", deductible_share: kind === 0 ? 1 + rnd(99) : null }));
      }
    }
    const ledger = ledgerOf(list);
    const ledger303 = ledger303Of(list);
    for (const [now, q] of [["2026-03-31", 1], ["2026-06-30", 2], ["2026-09-30", 3], ["2026-11-30", 4]] as const) {
      const s = summarize(profile, list, 2026, new Date(`${now}T10:00:00Z`));
      expect(s.quarter).toBe(q);
      const cum = (pick: (k: 1 | 2 | 3 | 4) => number) => ([1, 2, 3, 4] as const).filter((k) => k <= q).reduce((a, k) => a + pick(k), 0) / 100;
      expect(step(s.modelo130!, "M130.C01")).toBe(Math.max(0, cum((k) => ledger.issued.quarters[k].baseCents)));
      expect(step(s.modelo130!, "M130.C02")).toBe(Math.max(0, cum((k) => ledger.received.quarters[k].deductibleBaseCents)));
      expect(Math.abs(step(s.modelo130!, "M130.C06")) + 0).toBe(Math.max(0, cum((k) => ledger.issued.quarters[k].withholdingCents)));
      // el 303 se alimenta del libro de los tipos reconocidos (el 5 % se excluye con aviso)
      expect(Math.round(s.modelo303.result.totalOutputVat * 100)).toBe(ledger303.issued.quarters[q].vatCents);
      expect(Math.round(s.modelo303.result.totalInputVat * 100)).toBe(ledger303.received.quarters[q].deductibleVatCents);
    }
    // Y los acumulados del año del panel son los del libro.
    const s = summarize(profile, list, 2026, NOW);
    expect(Math.round(s.incomeYtd * 100)).toBe(ledger.issued.year.baseCents);
    expect(Math.round(s.expensesYtd * 100)).toBe(ledger.received.year.deductibleBaseCents);
  });
});
