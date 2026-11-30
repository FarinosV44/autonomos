import { describe, expect, it } from "vitest";
import { dueAlerts, alarmDaysByModel, daysBetween, daysLeftText, isValidAlertDays } from "@/lib/alerts";
import { buildReport, parseReportQuery, reportCsv } from "@/lib/report";
import { activityMonths, relevantDeadlines, summarize, type InvoiceRow, type ProfileRow } from "@/server/account";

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
const NOV30 = new Date("2026-11-30T10:00:00Z");

describe("panel: tu dinero frente a Hacienda (summarize)", () => {
  const s = summarize(profile, quarterly, 2026, NOV30);
  const r = s.moneySplit.result;

  it("el dinero estimado es lo cobrado menos el IVA y el 130 de los trimestres vencidos (calculado a mano)", () => {
    // Cobrado: 4 x 12.100 = 48.400. IVA ya ingresado: 3 x 2.100 = 6.300. 130 ya ingresados: 3 x 2.000 = 6.000.
    expect(r.cashEstimate).toBe(48_400 - 6_300 - 6_000);
    expect(s.modelo130PaidToDate).toBe(6_000);
  });

  it("IVA pendiente = el 303 del trimestre en curso; el 130 es el del trimestre; el resto es del cliente", () => {
    expect(r.vat).toBe(2_100);
    expect(r.irpfModelo130).toBe(2_000);
    expect(r.irpfModelo130 + r.irpfAnnual).toBe(Math.max(s.reserve.result.irpfToReserve, 2_000));
    expect(r.haciendaTotal).toBeCloseTo(r.vat + r.irpfModelo130 + r.irpfAnnual, 2);
    expect(r.yours).toBeCloseTo(r.cashEstimate - r.haciendaTotal, 2);
  });

  it("coincide con la reserva fiscal que ya enseñaba el panel", () => {
    expect(r.vat).toBe(s.reserve.result.vatToReserve);
  });

  it("sin facturas todo es cero y no hay error", () => {
    const e = summarize(profile, [], 2026, NOV30);
    expect(e.moneySplit.result).toMatchObject({ cashEstimate: 0, haciendaTotal: 0, yours: 0, haciendaSharePercent: 0 });
    expect(e.retaRegularization).toBeNull();
  });

  it("los gastos con IVA restan del dinero estimado (se paga el total) y reducen el IVA pendiente", () => {
    const withExpense = summarize(profile, [...quarterly, inv("2026-11-12", "received", 1_000)], 2026, NOV30);
    expect(withExpense.moneySplit.result.cashEstimate).toBe(r.cashEstimate - 1_210);
    expect(withExpense.moneySplit.result.vat).toBe(2_100 - 210);
  });
});

describe("panel: próximos plazos con importe estimado", () => {
  const s = summarize(profile, quarterly, 2026, NOV30);
  it("el 303 y el 130 del 4T llevan su importe y se marcan como provisionales (trimestre en curso)", () => {
    const m303 = s.upcoming.find((d) => d.key === "303-2026-4")!;
    const m130 = s.upcoming.find((d) => d.key === "130-2026-4")!;
    expect(m303.estimate).toEqual({ amount: 2_100, outcome: "a_ingresar", provisional: true });
    expect(m130.estimate).toEqual({ amount: 2_000, outcome: "a_ingresar", provisional: true });
    expect(m303.date).toBe("2027-02-01");
  });
  it("los modelos sin cálculo en el panel no llevan importe (no se inventa)", () => {
    const p = { ...profile, has_employees: true };
    const withEmployees = summarize(p, quarterly, 2026, NOV30);
    const m111 = withEmployees.upcoming.find((d) => d.model === "111");
    expect(m111).toBeTruthy();
    expect(m111!.estimate).toBeNull();
  });
  it("un trimestre cerrado y aún no vencido no es provisional", () => {
    const s2 = summarize(profile, quarterly, 2026, new Date("2026-10-05T10:00:00Z"));
    // 5 oct: está en el 4T, el 3T vence el 20 de octubre y ya está cerrado.
    const m303q3 = s2.upcoming.find((d) => d.key === "303-2026-3")!;
    expect(m303q3.estimate).toMatchObject({ amount: 2_100, outcome: "a_ingresar", provisional: false });
  });
  it("un 303 negativo sale como «a compensar» sin importe a pagar", () => {
    const s3 = summarize(profile, [inv("2026-11-05", "received", 5_000)], 2026, NOV30);
    const m303 = s3.upcoming.find((d) => d.key === "303-2026-4")!;
    expect(m303.estimate).toMatchObject({ amount: 0, outcome: "a_compensar" });
  });
  it("los plazos relevantes dependen del perfil", () => {
    const base = relevantDeadlines(profile, "2026-11-30").map((d) => d.model);
    expect(base).toContain("303");
    expect(base).not.toContain("115");
    expect(relevantDeadlines({ ...profile, rents_premises: true }, "2026-11-30").map((d) => d.model)).toContain("115");
  });
});

describe("panel: regularización de la cuota de autónomos", () => {
  it("con la base elegida y rendimientos más altos avisa de lo que habría que pagar", () => {
    const s = summarize({ ...profile, reta_base_monthly: 960.78 }, quarterly, 2026, NOV30);
    // 40.000 x 12/11 = 43.636,36 → x 0,93 / 12 = 3.381,82 €/mes → tramo 12, base mínima 1.519,61
    expect(s.retaRegularization!.result.expectedBracket).toBe(12);
    expect(s.retaRegularization!.result.outcome).toBe("a_pagar");
    expect(s.retaRegularization!.result.monthlyBaseGap).toBe(558.83);
    expect(s.retaRegularization!.result.annualDifference).toBe(2_112.38);
    expect(s.socialSecurityMonthlyFee).toBe(302.65); // 960,78 x 31,5 % = 302,6457
    expect(s.moneySplit.result.yoursAfterSocialSecurity).toBeCloseTo(s.moneySplit.result.yours - 302.65, 2);
  });
  it("sin base elegida no hay aviso; con una base acorde, tampoco diferencia", () => {
    expect(summarize(profile, quarterly, 2026, NOV30).retaRegularization).toBeNull();
    const ok = summarize({ ...profile, reta_base_monthly: 1_600 }, quarterly, 2026, NOV30);
    expect(ok.retaRegularization!.result.outcome).toBe("sin_diferencia");
  });
  it("si empezaste la actividad este año, la proyección cuenta los meses desde el inicio (no desde enero)", () => {
    const recent = [inv("2026-08-10", "issued", 10_000), inv("2026-11-10", "issued", 10_000)];
    const started = summarize({ ...profile, reta_base_monthly: 960.78, activity_start_date: "2026-07-01" }, recent, 2026, NOV30);
    // Julio a noviembre = 5 meses: 20.000 x 12/5 = 48.000 → 3.720 €/mes → tramo 13, base mínima 1.601,31 (calculado a mano)
    expect(started.retaRegularization!.result.projectedAnnualNetIncome).toBe(48_000);
    expect(started.retaRegularization!.result.expectedBracket).toBe(13);
    expect(started.retaRegularization!.result.annualDifference).toBe(2_421.2);
    // Sin la fecha de inicio se dividiría entre 11 meses y saldría una proyección mucho menor.
    const fromJan = summarize({ ...profile, reta_base_monthly: 960.78 }, recent, 2026, NOV30);
    expect(fromJan.retaRegularization!.result.projectedAnnualNetIncome).toBe(21_818.18);
  });
  it("meses de actividad: desde enero, desde el mes de inicio si es de este año, y nunca fuera de 1 a 12", () => {
    expect(activityMonths(11, 2026, null)).toBe(11);
    expect(activityMonths(11, 2026, "2026-07-15")).toBe(5);
    expect(activityMonths(11, 2026, "2026-11-30")).toBe(1);
    expect(activityMonths(11, 2026, "2026-12-01")).toBe(1);
    expect(activityMonths(11, 2026, "2025-03-01")).toBe(11);
    expect(activityMonths(11, 2026, "2027-03-01")).toBe(11);
    expect(activityMonths(12, 2025, "2025-04-01")).toBe(9);
    expect(activityMonths(11, 2026, "mal")).toBe(11);
  });
  it("con la tarifa plana vigente no se regulariza y se explica; vencida, sí", () => {
    const flat = summarize({ ...profile, reta_base_monthly: 960.78, flat_rate_until: "2027-03-01" }, quarterly, 2026, NOV30);
    expect(flat.retaRegularization).toBeNull();
    expect(flat.retaRegularizationSkipped).toBe("tarifa_plana");
    expect(flat.socialSecurityMonthlyFee).toBe(80); // la cuota fija de la tarifa plana, no base x tipo
    expect(summarize({ ...profile, reta_base_monthly: 960.78, flat_rate_until: "2026-11-30" }, quarterly, 2026, NOV30).retaRegularization).toBeNull();
    const expired = summarize({ ...profile, reta_base_monthly: 960.78, flat_rate_until: "2026-11-29" }, quarterly, 2026, NOV30);
    expect(expired.retaRegularization).not.toBeNull();
    expect(expired.retaRegularizationSkipped).toBeNull();
    // Sin base elegida no hay nada que omitir.
    expect(summarize({ ...profile, flat_rate_until: "2027-03-01" }, quarterly, 2026, NOV30).retaRegularizationSkipped).toBeNull();
  });
  it("no se calcula para sociedades", () => {
    expect(summarize({ ...profile, entity_type: "sociedad", reta_base_monthly: 960.78 }, quarterly, 2026, NOV30).retaRegularization).toBeNull();
  });
});

describe("informes", () => {
  const s = summarize(profile, [...quarterly, inv("2026-02-12", "received", 2_000)], 2026, NOV30);
  const report = buildReport(s);
  it("trimestres y total del ejercicio cuadran entre sí (en céntimos)", () => {
    expect(report.rows).toHaveLength(4);
    expect(report.rows[0]).toMatchObject({ quarter: 1, incomeCents: 1_000_000, expenseCents: 200_000, profitCents: 800_000, vatOutCents: 210_000, vatInCents: 42_000, vat303Cents: 168_000, irpf130Cents: 160_000 });
    expect(report.total.incomeCents).toBe(4_000_000);
    expect(report.total.profitCents).toBe(report.rows.reduce((a, r) => a + r.profitCents, 0));
    expect(report.total.vat303Cents).toBe(report.rows.reduce((a, r) => a + (r.vat303Cents ?? 0), 0));
    expect(report.total.invoiceCount).toBe(5);
  });
  it("el 130 del informe coincide con el del panel", () => {
    expect(report.rows[3].irpf130Cents).toBe(Math.round(s.modelo130!.result.amountToPay * 100));
  });
  it("un trimestre sin empezar no tiene 303 ni 130", () => {
    const early = buildReport(summarize(profile, quarterly, 2026, new Date("2026-05-15T10:00:00Z")));
    expect(early.rows[2].vat303Cents).toBeNull();
    expect(early.rows[3].irpf130Cents).toBeNull();
    expect(early.rows[1].vat303Cents).not.toBeNull();
  });
  it("CSV: cabecera, cinco filas, coma decimal y versión del motor", () => {
    const csv = reportCsv(2026, report, "0.6.1");
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines).toHaveLength(6);
    expect(lines[0].split(";")[0]).toBe("Ejercicio");
    expect(lines[1]).toBe("2026;1T;2;10000,00;2000,00;8000,00;2100,00;420,00;1680,00;0,00;1600,00;0.6.1");
    expect(lines[5].startsWith("2026;Total;")).toBe(true);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });
  it("CSV con trimestre: solo esa fila, sin el total del ejercicio", () => {
    const lines = reportCsv(2026, report, "0.6.1", 3).replace(/^﻿/, "").trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1].startsWith("2026;3T;")).toBe(true);
    expect(lines[1]).not.toContain("Total");
    expect(reportCsv(2026, report, "0.6.1", null).trim().split("\r\n")).toHaveLength(6);
  });
  it("parámetros del informe: solo ejercicios con cálculo y trimestre válido", () => {
    const ys = [2025, 2026];
    expect(parseReportQuery("2025", "3", 2026, ys)).toEqual({ year: 2025, quarter: 3 });
    expect(parseReportQuery(undefined, undefined, 2026, ys)).toEqual({ year: 2026, quarter: null });
    expect(parseReportQuery("2026", "all", 2026, ys)).toEqual({ year: 2026, quarter: null });
    for (const [y, q] of [["2024", null], ["20x6", null], ["2026", "5"], ["2026", "0"], ["2026", "1;2"], ["2099", null]] as const) expect(parseReportQuery(y, q, 2026, ys), `${y} ${q}`).toBeNull();
  });
});

describe("alertas de plazos", () => {
  const deadlines = [
    { key: "303-2026-4", date: "2027-02-01", model: "303" },
    { key: "130-2026-4", date: "2027-02-01", model: "130" },
    { key: "100-2026", date: "2027-06-30", model: "100" },
  ];
  it("un aviso se activa solo dentro de la antelación elegida y hasta el día del plazo", () => {
    const alerts = [{ model: "303", days_before: 5 }, { model: "100", days_before: 10 }];
    expect(dueAlerts(deadlines, alerts, "2027-01-20")).toEqual([]);
    const near = dueAlerts(deadlines, alerts, "2027-01-28");
    expect(near.map((a) => a.deadline.key)).toEqual(["303-2026-4"]);
    expect(near[0]).toMatchObject({ daysLeft: 4, alertDays: 5 });
    expect(dueAlerts(deadlines, alerts, "2027-02-01").map((a) => a.daysLeft)).toEqual([0]);
    expect(dueAlerts(deadlines, alerts, "2027-02-02")).toEqual([]);
  });
  it("un modelo sin alerta no avisa; la antelación 0 avisa solo el mismo día", () => {
    expect(dueAlerts(deadlines, [], "2027-01-31")).toEqual([]);
    expect(dueAlerts(deadlines, [{ model: "130", days_before: 0 }], "2027-01-31")).toEqual([]);
    expect(dueAlerts(deadlines, [{ model: "130", days_before: 0 }], "2027-02-01")).toHaveLength(1);
  });
  it("días entre fechas, textos y validación", () => {
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2027-02-01", "2027-02-01")).toBe(0);
    expect(daysLeftText(0)).toBe("vence hoy");
    expect(daysLeftText(1)).toBe("vence mañana");
    expect(daysLeftText(4)).toBe("faltan 4 días");
    expect(isValidAlertDays(0)).toBe(true);
    expect(isValidAlertDays(60)).toBe(true);
    for (const v of [-1, 61, 1.5, "3", null, NaN]) expect(isValidAlertDays(v)).toBe(false);
  });
  it("el mapa para el .ics descarta filas inválidas", () => {
    expect(alarmDaysByModel([{ model: "303", days_before: 3 }, { model: "130", days_before: 99 }])).toEqual({ "303": 3 });
  });
});
