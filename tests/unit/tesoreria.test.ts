/**
 * Predicción de tesorería (plan Pro): composición con los datos del titular (src/server/tesoreria.ts), CSV, y control de plan
 * en la página /app/tesoreria/ y en la descarga /api/informes/tesoreria. El cálculo está en tests/unit/tax-engine-tesoreria.test.ts.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { retaMonthlyFee } from "@cuadra/tax-engine";
import { CASH_FORECAST_HEADERS, cashForecastCsv } from "@/lib/cash-forecast-view";
import type { InvoiceRow, ProfileRow } from "@/server/account";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const profile: ProfileRow = {
  id: USER, full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done", reta_base_monthly: 960.78,
};
let n = 0;
const inv = (direction: "issued" | "received", date: string, base: number, name: string, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, direction, number: `${direction === "issued" ? "F" : "G"}-${n}`, issue_date: date, counterparty_name: name, concept: null,
  base_cents: base * 100, vat_rate: 21, vat_cents: base * 21, withholding_cents: 0, total_cents: base * 121,
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});
const invoices: InvoiceRow[] = [
  inv("issued", "2026-10-05", 6_000, "Cliente al día", { payment_status: "paid" }),
  inv("issued", "2026-11-10", 5_000, "Estudio Marina", { payment_status: "pending", due_date: "2026-12-20" }),
  inv("issued", "2026-10-01", 2_000, "Reformas Lopez", { payment_status: "pending", due_date: "2026-11-01", number: "=SUMA(1)" }),
  inv("issued", "2026-12-01", 3_000, "Cliente a 135 días", { payment_status: "pending", due_date: "2027-04-15" }),
  inv("received", "2026-11-20", 400, "Papelería Central", { payment_status: "pending", due_date: "2026-12-03" }),
  inv("received", "2026-12-01", 1_000, "Asesoría Ruiz", { payment_status: "pending", withholding_kind: "profesional", withholding_cents: 15_000, total_cents: 106_000 }),
  inv("received", "2026-11-22", 300, "Seguro del local", { payment_status: "paid" }),
  inv("issued", "2026-11-15", 700, "Borrador", { status: "draft", payment_status: "pending", due_date: "2026-12-15" }),
];
const DEC = new Date("2026-12-09T10:00:00Z");
const cents = (eur: number) => Math.round(eur * 100);

const state = { allowed: true, feature: "" as string, balance: null as null | { balanceCents: number; balanceDate: string } };
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`redirect ${url}`); }, usePathname: () => "/app/tesoreria/" }));
vi.mock("@/lib/supabase/server", () => ({ createSessionClient: async () => ({}) }));
vi.mock("@/lib/supabase/mfa-session", () => ({ sessionMfaState: async () => ({ user: { id: USER }, blocked: false, amr: [] }) }));
vi.mock("@/server/session", () => ({ requireSessionUser: async () => ({ supabase: {}, user: { id: USER }, amr: [] }) }));
vi.mock("@/server/http", () => ({ limiters: { api: { check: () => ({ ok: true }) } } }));
vi.mock("@/server/billing/features", () => ({
  FEATURE_NAME: { tesoreria: "La predicción de tesorería" },
  featureAccess: async (_s: unknown, _u: string, feature: string) => {
    state.feature = feature;
    return { allowed: state.allowed, requiredPlan: "Pro" };
  },
}));
vi.mock("@/server/liquidity", () => ({ loadLatestBalance: async () => state.balance }));
vi.mock("@/server/account", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/account")>();
  return { ...real, loadAccount: async () => ({ profile, invoices, warnings: [], assets: [] }) };
});

const { forecastInputs, buildCashForecast } = await import("@/server/tesoreria");

describe("entradas de la previsión con los datos del titular", () => {
  const { input } = forecastInputs(profile, invoices, [], { balanceCents: 50_000, balanceDate: "2026-12-07" }, DEC);

  it("solo facturas confirmadas pendientes, con su texto y lo que de verdad se cobra o se paga", () => {
    expect(input.today).toBe("2026-12-09");
    expect(input.opening).toEqual({ balanceCents: 50_000, date: "2026-12-07" });
    expect(input.receivables!.map((r) => [r.label, r.dueDate, r.amountCents])).toEqual([
      ["F-2 · Estudio Marina", "2026-12-20", 605_000],
      ["=SUMA(1) · Reformas Lopez", "2026-11-01", 242_000],
      ["F-4 · Cliente a 135 días", "2027-04-15", 363_000],
    ]);
    expect(input.payables!.map((p) => [p.label, p.amountCents, p.withholdingCents, p.withholdingModel])).toEqual([
      ["G-5 · Papelería Central", 48_400, 0, null],
      ["G-6 · Asesoría Ruiz", 106_000, 15_000, "111"],
    ]);
  });

  it("303 y 130 del 4T con su plazo real (30/01/2027 es sábado: 01/02/2027) y la cuota de la base indicada", () => {
    // 303 4T: IVA repercutido (6.000 + 5.000 + 2.000 + 3.000) × 21 % = 3.360 − soportado (400 + 1.000 + 300) × 21 % = 357 → 3.003,00.
    // 130 4T: (16.000 − 1.700) × 20 % = 2.860,00 (sin pagos previos ni retenciones).
    expect(input.taxes).toEqual([
      { id: "130-2026-4", model: "130", period: "4T 2026", dueDate: "2027-02-01", amountCents: 286_000, provisional: true },
      { id: "303-2026-4", model: "303", period: "4T 2026", dueDate: "2027-02-01", amountCents: 300_300, provisional: true },
    ]);
    // Cada mes con los tipos de su año (el saldo es del 07/12: desde diciembre hasta marzo, fin del horizonte).
    expect(input.socialSecurityFees).toEqual([
      { month: "2026-12", feeCents: cents(retaMonthlyFee(2026, 960.78)) },
      ...["2027-01", "2027-02", "2027-03"].map((month) => ({ month, feeCents: cents(retaMonthlyFee(2027, 960.78)) })),
    ]);
  });

  it("criterio de caja y módulos: el 303 del panel (por fecha de factura) no se descuenta y se dice por qué", () => {
    const caja = forecastInputs({ ...profile, vat_regime: "criterio_caja" }, invoices, [], null, DEC);
    expect(caja.input.taxes!.map((t) => t.id)).toEqual(["130-2026-4"]);
    expect(caja.notes.some((n) => n.startsWith("Con criterio de caja") && n.includes("no incluye el modelo 303"))).toBe(true);
    const modulos = forecastInputs({ ...profile, irpf_regime: "modulos", estimation_mode: "modulos" }, invoices, [], null, DEC);
    expect(modulos.input.taxes!.filter((t) => t.model === "303" || t.model === "130")).toEqual([]);
    expect(modulos.notes.some((n) => n.startsWith("En módulos") && n.includes("no incluye el modelo 303"))).toBe(true);
    // Régimen general: sin nota.
    expect(forecastInputs(profile, invoices, [], null, DEC).notes.some((n) => n.includes("modelo 303"))).toBe(false);
  });

  it("tarifa plana que termina el 31/12/2026: diciembre con la cuota fija y, desde enero, la de la base con los tipos de 2027", () => {
    const flat = forecastInputs({ ...profile, flat_rate_until: "2026-12-31" }, invoices, [], null, DEC);
    expect(flat.input.socialSecurityFees).toEqual([
      { month: "2026-12", feeCents: cents(retaMonthlyFee(2026, 0, true)) },
      ...["2027-01", "2027-02", "2027-03"].map((month) => ({ month, feeCents: cents(retaMonthlyFee(2027, 960.78)) })),
    ]);
    const f = buildCashForecast(flat)!;
    expect(f.result.movements.filter((m) => m.kind === "cuota").map((m) => -m.amountCents)).toEqual([cents(retaMonthlyFee(2026, 0, true)), cents(retaMonthlyFee(2027, 960.78)), cents(retaMonthlyFee(2027, 960.78))]);
    // Sin base de cotización: solo diciembre, y se avisa de que después no hay cuota.
    const noBase = forecastInputs({ ...profile, flat_rate_until: "2026-12-31", reta_base_monthly: null }, invoices, [], null, DEC);
    expect(noBase.input.socialSecurityFees).toEqual([{ month: "2026-12", feeCents: cents(retaMonthlyFee(2026, 0, true)) }]);
    expect(noBase.notes).toContain("Tu tarifa plana termina el 31/12/2026 y no has indicado tu base de cotización: desde entonces la previsión no incluye la cuota de autónomos. Indícala en Ajustes.");
  });

  it("regresión: un saldo de otro año (01/12/2025) no quita del horizonte el 303 y el 130 del 4T 2026", () => {
    const inputs = forecastInputs(profile, invoices, [], { balanceCents: 500_000, balanceDate: "2025-12-01" }, DEC);
    expect(inputs.input.taxes!.filter((t) => t.period === "4T 2026").map((t) => [t.id, t.dueDate, t.amountCents])).toEqual([
      ["130-2026-4", "2027-02-01", 286_000],
      ["303-2026-4", "2027-02-01", 300_300],
    ]);
    const f = buildCashForecast(inputs)!;
    expect(f.result.movements.map((m) => m.key)).toEqual(expect.arrayContaining(["impuesto:130-2026-4", "impuesto:303-2026-4"]));
    // Más de 12 meses: se revisa desde el 09/12/2025 y se dice que antes hubo más.
    expect(inputs.input.sinceBalanceFrom).toBe("2025-12-09");
    expect(f.warnings.some((w) => w.startsWith("Tu saldo es del 01/12/2025: desde el 09/12/2025 vencieron") && w.includes("y antes, otros pagos que no hemos revisado"))).toBe(true);
  });

  it("un saldo de hace años (01/01/2021) no rompe la previsión: la revisión hacia atrás se limita a 12 meses", () => {
    const inputs = forecastInputs(profile, invoices, [], { balanceCents: 500_000, balanceDate: "2021-01-01" }, DEC);
    expect(inputs.input.socialSecurityFees!.length).toBeLessThanOrEqual(16);
    expect(inputs.input.socialSecurityFees![0].month).toBe("2025-12");
    const f = buildCashForecast(inputs);
    expect(f).not.toBeNull();
    expect(f!.result.opening).toMatchObject({ date: "2021-01-01", stale: true });
    expect(f!.warnings.some((w) => w.startsWith("Tu saldo es del 01/01/2021:") && w.includes("y antes"))).toBe(true);
    expect(f!.result.movements.map((m) => m.key)).toContain("impuesto:303-2026-4");
  });

  it("saldo del 12/10: avisa de que desde entonces vencieron el 303 y el 130 del 3T y las cuotas", () => {
    const q3 = [...invoices, inv("issued", "2026-08-10", 1_000, "Cliente del verano", { payment_status: "paid" })];
    const inputs = forecastInputs(profile, q3, [], { balanceCents: 500_000, balanceDate: "2026-10-12" }, DEC);
    expect(inputs.input.taxes!.filter((t) => t.period === "3T 2026").map((t) => [t.id, t.dueDate, t.amountCents])).toEqual([
      ["130-2026-3", "2026-10-20", 20_000],
      ["303-2026-3", "2026-10-20", 21_000],
    ]);
    const f = buildCashForecast(inputs)!;
    expect(f.warnings).toContain("Tu saldo es del 12/10/2026; desde entonces vencieron el modelo 130 del 3T 2026, el modelo 303 del 3T 2026 y la cuota de autónomos de octubre y noviembre: si ya los pagaste, actualiza el saldo para que la previsión parta de la cifra real.");
  });

  it("la previsión enseña de dónde sale cada línea y avisa del descubierto", () => {
    const f = buildCashForecast(forecastInputs(profile, invoices, [], { balanceCents: 50_000, balanceDate: "2026-12-07" }, DEC))!;
    const keys = f.result.movements.map((m) => m.key);
    expect(keys).toContain(`cobro:${invoices[1].id}`);
    expect(keys).toContain(`retencion:${invoices[5].id}`);
    expect(keys).toContain("impuesto:303-2026-4");
    expect(f.result.movements.find((m) => m.key === `retencion:${invoices[5].id}`)).toMatchObject({ date: "2027-01-20", amountCents: -15_000 });
    expect(f.result.overdueReceivables.map((o) => o.id)).toEqual([invoices[2].id]);
    expect(f.result.firstNegative).not.toBeNull();
    expect(f.warnings[0]).toMatch(/^Te quedarías en descubierto la semana del /);
  });

  it("en enero, el 4T del año anterior sale de su ejercicio y ya no es provisional; sin base de cotización no hay cuota", () => {
    const jan = forecastInputs({ ...profile, reta_base_monthly: null }, invoices, [], null, new Date("2027-01-10T10:00:00Z"));
    expect(jan.input.taxes!.find((t) => t.id === "303-2026-4")).toMatchObject({ amountCents: 300_300, provisional: false });
    expect(jan.input.socialSecurityFees).toBeNull();
    expect(jan.input.opening).toBeNull();
  });

  it("CSV: cabecera, saldo de partida, una fila por línea y texto sin fórmulas", () => {
    const f = buildCashForecast(forecastInputs(profile, invoices, [], null, DEC))!;
    const csv = cashForecastCsv(f.result, "0.16.0");
    const rows = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(rows[0]).toBe(CASH_FORECAST_HEADERS.join(";"));
    expect(rows[1]).toContain("Saldo de partida");
    expect(rows).toHaveLength(2 + f.result.movements.length + f.result.overdueReceivables.length);
    expect(csv).toContain("'=SUMA(1) · Reformas Lopez");
    expect(csv).not.toMatch(/;=SUMA/);
  });
});

describe("control de plan de la predicción de tesorería", () => {
  beforeEach(() => {
    state.allowed = true;
    state.feature = "";
    state.balance = null;
  });

  it("la página pide la función «tesoreria» y, sin el plan, enseña el aviso de mejora sin calcular nada", async () => {
    state.allowed = false;
    const { default: Page } = await import("@/app/app/tesoreria/page");
    const html = renderToStaticMarkup(await Page());
    expect(state.feature).toBe("tesoreria");
    expect(html).toContain("upgrade-notice");
    expect(html).toContain("La predicción de tesorería está en el plan Pro");
    expect(html).not.toContain("cash-forecast");
  });

  it("con el plan, la página enseña la previsión", async () => {
    state.balance = { balanceCents: 2_500_000, balanceDate: "2026-12-07" };
    const { default: Page } = await import("@/app/app/tesoreria/page");
    const html = renderToStaticMarkup(await Page());
    expect(html).toContain('data-testid="cash-forecast"');
    expect(html).toContain("Saldo semana a semana");
    expect(html).toContain('href="/api/informes/tesoreria"');
  });

  it("la descarga CSV exige el mismo plan (403) y con él entrega el CSV", async () => {
    const { GET } = await import("@/app/api/informes/tesoreria/route");
    state.allowed = false;
    const denied = await GET(new Request("https://x.test/api/informes/tesoreria"));
    expect(state.feature).toBe("tesoreria");
    expect(denied.status).toBe(403);
    state.allowed = true;
    // A fecha de hoy: un ?year= no se usa ni puede dar 400, y el fichero lleva la fecha.
    const ok = await GET(new Request("https://x.test/api/informes/tesoreria?year=1999"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Content-Type")).toContain("text/csv");
    expect(ok.headers.get("Content-Disposition")).toMatch(/filename="prevision-de-tesoreria-\d{4}-\d{2}-\d{2}\.csv"/);
    expect(await ok.text()).toContain("Saldo de partida");
  });
});
