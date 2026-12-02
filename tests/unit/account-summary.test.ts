import { describe, expect, it } from "vitest";
import { resolveFiscalYear, summarize, type InvoiceRow, type ProfileRow } from "@/server/account";

const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done",
};
let n = 0;
const inv = (date: string, direction: "issued" | "received", base: number, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: `i${n++}`, direction, number: null, issue_date: date, counterparty_name: null, concept: null,
  base_cents: base * 100, vat_rate: 21, vat_cents: base * 21, withholding_cents: 0, total_cents: base * 121,
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});
const quarterly = ["2026-02-10", "2026-05-10", "2026-08-10", "2026-11-10"].map((d) => inv(d, "issued", 10_000));

describe("summarize (panel del cliente)", () => {
  it("el 130 del trimestre descuenta los pagos fraccionados anteriores", () => {
    const s = summarize(profile, quarterly, 2026, new Date("2026-11-30T10:00:00Z"));
    expect(s.quarter).toBe(4);
    expect(s.modelo130!.result.amountToPay).toBe(2000); // 20 % de 40.000 menos 6.000 ya pagados
    expect(s.modelo130PaidToDate).toBe(6000);
  });

  it("los gastos de uso mixto cuentan por su porcentaje", () => {
    const s = summarize(profile, [...quarterly, inv("2026-11-12", "received", 1000, { deductibility: "partial", deductible_share: 50 })], 2026, new Date("2026-11-30T10:00:00Z"));
    expect(s.expensesYtd).toBe(500);
    expect(s.modelo303.result.totalInputVat).toBe(105);
  });

  it("a final de año muestra los plazos de enero del año siguiente", () => {
    for (const day of ["2026-10-21", "2026-11-30", "2026-12-31"]) {
      const s = summarize(profile, quarterly, 2026, new Date(`${day}T12:00:00Z`));
      expect(s.upcoming.length).toBeGreaterThan(0);
      expect(s.upcoming[0].date >= day).toBe(true);
    }
  });

  it("usa la fecha de Madrid, no la UTC", () => {
    // 31 dic 23:30 UTC ya es 1 de enero en Madrid
    expect(resolveFiscalYear(new Date("2025-12-31T23:30:00Z")).year).toBe(2026);
  });

  it("un ejercicio sin parámetros se indica y no mezcla facturas", () => {
    // 2027 ya tiene parámetros (provisionales); el primer año sin ellos es 2028 y se sigue enseñando 2027.
    const fy = resolveFiscalYear(new Date("2028-03-15T12:00:00Z"));
    expect(fy).toEqual({ year: 2027, currentYear: 2028, unsupported: true, provisional: true });
    const q27 = ["2027-02-10", "2027-05-10", "2027-08-10", "2027-11-10"].map((d) => inv(d, "issued", 10_000));
    const s = summarize(profile, [...q27, inv("2028-02-01", "issued", 5000)], fy.year, new Date("2028-03-15T12:00:00Z"));
    expect(s.incomeYtd).toBe(40_000);
    expect(s.outOfYearInvoices).toBe(1);
  });

  it("abonos que dejan el acumulado en negativo o una edad imposible no rompen el panel", () => {
    const credit = [inv("2026-02-10", "issued", 1000), inv("2026-02-11", "issued", -3000), inv("2026-02-12", "received", -500)];
    expect(() => summarize({ ...profile, birth_year: 1900 }, credit, 2026, new Date("2026-03-01T12:00:00Z"))).not.toThrow();
  });

  it("el 5 de abril el 130 y el 303 del 1T aún no vencidos siguen en la reserva", () => {
    const feb = [inv("2026-02-10", "issued", 30_000)];
    const march = summarize(profile, feb, 2026, new Date("2026-03-31T10:00:00Z"));
    const april = summarize(profile, feb, 2026, new Date("2026-04-05T10:00:00Z"));
    expect(april.modelo130PaidToDate).toBe(0);
    // Antes del arreglo caía a ~3.254 €: debe cubrir al menos el 303 (6.300 €) y el 130 (6.000 €) pendientes.
    expect(april.reserve.result.totalToReserve).toBeGreaterThan(12_300);
    expect(march.reserve.result.totalToReserve).toBeGreaterThan(12_300);
    const may = summarize(profile, feb, 2026, new Date("2026-05-05T10:00:00Z"));
    expect(may.modelo130PaidToDate).toBe(6000);
  });
});
