import { describe, expect, it } from "vitest";
import { ENGINE_VERSION, addDays, calculateCashForecast, lastBusinessDayOfMonth, type CashForecastInput } from "@cuadra/tax-engine";

/**
 * Predicción de tesorería (motor 0.16.0). Ejemplo calculado a mano con hoy = miércoles 09/12/2026 y 13 semanas
 * (horizonte hasta el 09/03/2027):
 *   saldo 1.000,00 € (indicado el 01/12/2026)
 *   09/12 pago vencido de P (363,00) se supone hoy ........................ 637,00
 *   20/12 cobro de A (vence el 20/12) +1.210,00 ............................ 1.847,00
 *   31/12 cuota de diciembre −300,00 y pago de Q sin vencimiento (01/12 + 30 días) −242,00 ... 1.305,00
 *   20/01/2027 retención de Q en el 111 del 4T 2026 −30,00 .................. 1.275,00
 *   29/01 cuota de enero (31/01 es domingo) −300,00 ........................ 975,00
 *   01/02 303 del 4T (30/01 es sábado) −840,00 ............................. 135,00
 *   26/02 cuota de febrero (28/02 es domingo) −300,00 ...................... −165,00  ← descubierto, semana del 24/02
 *   B (sin vencimiento, emitida el 01/11: debía cobrarse el 01/12) no se cuenta; C (vence el 01/04/2027) queda fuera.
 */
const BASE: CashForecastInput = {
  fiscalYear: 2026,
  today: "2026-12-09",
  opening: { balanceCents: 100_000, date: "2026-12-01" },
  receivables: [
    { id: "A", label: "F-1 · Cliente A", issueDate: "2026-11-20", dueDate: "2026-12-20", amountCents: 121_000 },
    { id: "B", label: "F-2 · Cliente B", issueDate: "2026-11-01", dueDate: null, amountCents: 50_000 },
    { id: "C", label: "F-3 · Cliente C", issueDate: "2026-12-01", dueDate: "2027-04-01", amountCents: 20_000 },
  ],
  payables: [
    { id: "P", label: "G-1 · Proveedor P", issueDate: "2026-11-05", dueDate: "2026-12-05", amountCents: 36_300 },
    { id: "Q", label: "G-2 · Asesor Q", issueDate: "2026-12-01", dueDate: null, amountCents: 24_200, withholdingCents: 3_000, withholdingModel: "111" },
  ],
  taxes: [
    { id: "303-2026-4", model: "303", period: "4T 2026", dueDate: "2027-02-01", amountCents: 84_000, provisional: true },
    { id: "130-2026-4", model: "130", period: "4T 2026", dueDate: "2027-02-01", amountCents: 0, provisional: true },
    { id: "303-2026-3", model: "303", period: "3T 2026", dueDate: "2026-11-20", amountCents: 99_999 },
  ],
  socialSecurityFees: ["2026-12", "2027-01", "2027-02", "2027-03"].map((month) => ({ month, feeCents: 30_000 })),
};

describe("calendario de la previsión", () => {
  it("último día hábil del mes y suma de días", () => {
    expect(lastBusinessDayOfMonth(2026, 12)).toBe("2026-12-31");
    expect(lastBusinessDayOfMonth(2027, 1)).toBe("2027-01-29");
    expect(lastBusinessDayOfMonth(2027, 2)).toBe("2027-02-26");
    expect(lastBusinessDayOfMonth(2026, 10)).toBe("2026-10-30");
    expect(addDays("2026-12-09", 90)).toBe("2027-03-09");
    expect(addDays("2027-02-27", 2)).toBe("2027-03-01");
  });
});

describe("calculateCashForecast", () => {
  const r = calculateCashForecast(BASE);
  const res = r.result;

  it("horizonte de 13 semanas desde hoy", () => {
    expect(r.engineVersion).toBe(ENGINE_VERSION);
    expect(r.calculation).toBe("cash-forecast");
    expect(res.horizonEnd).toBe("2027-03-09");
    expect(res.weeks).toHaveLength(13);
    expect(res.weeks[0]).toMatchObject({ start: "2026-12-09", end: "2026-12-15", openingCents: 100_000, outflowsCents: 36_300, inflowsCents: 0, closingCents: 63_700, lowestCents: 63_700, lowestDate: "2026-12-09" });
    expect(res.weeks[12]).toMatchObject({ start: "2027-03-03", end: "2027-03-09" });
  });

  it("cada línea, en su fecha y con su origen (ejemplo a mano)", () => {
    expect(res.movements.map((m) => [m.date, m.key, m.amountCents, m.week])).toEqual([
      ["2026-12-09", "pago:P", -36_300, 0],
      ["2026-12-20", "cobro:A", 121_000, 1],
      ["2026-12-31", "cuota:2026-12", -30_000, 3],
      ["2026-12-31", "pago:Q", -24_200, 3],
      ["2027-01-20", "retencion:Q", -3_000, 6],
      ["2027-01-29", "cuota:2027-01", -30_000, 7],
      ["2027-02-01", "impuesto:303-2026-4", -84_000, 7],
      ["2027-02-26", "cuota:2027-02", -30_000, 11],
    ]);
    const byKey = Object.fromEntries(res.movements.map((m) => [m.key, m]));
    expect(byKey["pago:P"].basis).toBe("vencido_hoy");
    expect(byKey["pago:Q"].basis).toBe("plazo_legal");
    expect(byKey["cobro:A"]).toMatchObject({ basis: "vencimiento", ref: "A", label: "F-1 · Cliente A" });
    expect(byKey["retencion:Q"].label).toBe("Retención de G-2 · Asesor Q (modelo 111 del 4T 2026)");
    expect(byKey["impuesto:303-2026-4"]).toMatchObject({ label: "Modelo 303 del 4T 2026", provisional: true });
    // Un 130 a cero y un 303 con el plazo ya pasado no generan línea.
    expect(res.movements.some((m) => m.key.includes("130-2026-4") || m.key.includes("303-2026-3"))).toBe(false);
  });

  it("totales, saldo final, punto más bajo y descubierto", () => {
    expect(res.totals).toEqual({ inflowsCents: 121_000, outflowsCents: 237_500, taxesCents: 87_000, socialSecurityCents: 90_000, closingCents: -16_500 });
    expect(res.weeks[12].closingCents).toBe(-16_500);
    expect(res.lowest).toEqual({ balanceCents: -16_500, date: "2027-02-26", week: 11 });
    expect(res.firstNegative).toEqual({ date: "2027-02-26", week: 11, weekStart: "2027-02-24", balanceCents: -16_500 });
    expect(r.warnings[0]).toMatch(/^Te quedarías en descubierto la semana del 24\/02\/2027: el 26\/02\/2027 el saldo bajaría a .165,00 €\.$/);
  });

  it("totales por mes", () => {
    expect(res.months).toEqual([
      { month: "2026-12", inflowsCents: 121_000, outflowsCents: 90_500, netCents: 30_500, closingCents: 130_500, partial: true },
      { month: "2027-01", inflowsCents: 0, outflowsCents: 33_000, netCents: -33_000, closingCents: 97_500, partial: false },
      { month: "2027-02", inflowsCents: 0, outflowsCents: 114_000, netCents: -114_000, closingCents: -16_500, partial: false },
      { month: "2027-03", inflowsCents: 0, outflowsCents: 0, netCents: 0, closingCents: -16_500, partial: true },
    ]);
  });

  it("los cobros atrasados se enseñan aparte y no se cuentan; los de después del horizonte, tampoco", () => {
    expect(res.overdueReceivables).toEqual([{ id: "B", label: "F-2 · Cliente B", expectedDate: "2026-12-01", basis: "plazo_legal", daysLate: 8, amountCents: 50_000 }]);
    expect(res.overdueReceivablesCents).toBe(50_000);
    expect(res.later).toEqual({ receivablesCount: 1, receivablesCents: 20_000, payablesCount: 0, payablesCents: 0 });
    expect(r.warnings.some((w) => w.includes("1 cobro que ya debería haber llegado (500,00 €)"))).toBe(true);
  });

  it("saldo de partida y supuestos visibles", () => {
    expect(res.opening).toEqual({ balanceCents: 100_000, date: "2026-12-01", ageDays: 8, stale: false, assumedZero: false });
    expect(r.assumptions.length).toBeGreaterThanOrEqual(6);
    expect(r.sources.map((s) => s.id)).toContain("LEY_3_2004");
    expect(r.breakdown.find((b) => b.ruleId === "TES.SALDO_FINAL")?.value).toBe(-165);
  });

  it("es determinista", () => {
    expect(calculateCashForecast(BASE).calculationId).toBe(r.calculationId);
  });
});

describe("casos límite", () => {
  it("sin saldo indicado parte de 0 y lo dice; sin base de cotización no hay cuota y lo dice", () => {
    const r = calculateCashForecast({ ...BASE, opening: null, socialSecurityFees: null });
    expect(r.result.opening).toMatchObject({ balanceCents: 0, assumedZero: true, date: null });
    expect(r.result.socialSecurityIncluded).toBe(false);
    expect(r.result.movements.some((m) => m.kind === "cuota")).toBe(false);
    expect(r.warnings.some((w) => w.startsWith("No has indicado el saldo"))).toBe(true);
    expect(r.warnings.some((w) => w.startsWith("No has indicado tu base de cotización"))).toBe(true);
  });

  it("el mismo día salen los pagos antes de entrar los cobros (el punto más bajo no se subestima)", () => {
    const r = calculateCashForecast({
      fiscalYear: 2026,
      today: "2026-12-09",
      opening: { balanceCents: 0, date: "2026-12-09" },
      receivables: [{ id: "a", label: "Cobro", issueDate: "2026-12-01", dueDate: "2026-12-10", amountCents: 10_000 }],
      payables: [{ id: "b", label: "Pago", issueDate: "2026-12-01", dueDate: "2026-12-10", amountCents: 10_000 }],
      socialSecurityFees: [],
    });
    expect(r.result.lowest).toEqual({ balanceCents: -10_000, date: "2026-12-10", week: 0 });
    expect(r.result.totals.closingCents).toBe(0);
    expect(r.result.firstNegative?.date).toBe("2026-12-10");
  });

  it("saldo antiguo: avisa; saldo negativo de partida: descubierto desde hoy", () => {
    const old = calculateCashForecast({ ...BASE, opening: { balanceCents: 100_000, date: "2026-10-01" } });
    expect(old.result.opening.stale).toBe(true);
    expect(old.warnings.some((w) => w.includes("tiene 69 días"))).toBe(true);
    const neg = calculateCashForecast({ ...BASE, opening: { balanceCents: -1, date: "2026-12-09" }, receivables: [], payables: [], taxes: [], socialSecurityFees: null });
    expect(neg.result.firstNegative).toEqual({ date: "2026-12-09", week: 0, weekStart: "2026-12-09", balanceCents: -1 });
    // Sin «Te quedarías…»: la cuenta YA está en descubierto.
    expect(neg.warnings[0]).toMatch(/^Tu cuenta ya parte en descubierto: el saldo que indicaste el 09\/12\/2026 es de .0,01 €\.$/);
    const negWorse = calculateCashForecast({ ...BASE, opening: { balanceCents: -1_000, date: "2026-12-09" } });
    expect(negWorse.warnings[0]).toMatch(/^Tu cuenta ya parte en descubierto: .*el punto más bajo sería .* el 26\/02\/2027\.$/);
  });

  it("saldo anterior a plazos ya vencidos: avisa de lo que venció entretanto (impuestos con importe y cuotas)", () => {
    const r = calculateCashForecast({
      ...BASE,
      opening: { balanceCents: 100_000, date: "2026-10-12" },
      taxes: [
        { id: "303-2026-3", model: "303", period: "3T 2026", dueDate: "2026-10-20", amountCents: 50_000 },
        { id: "130-2026-3", model: "130", period: "3T 2026", dueDate: "2026-10-20", amountCents: 20_000 },
        { id: "111-2026-3", model: "111", period: "3T 2026", dueDate: "2026-10-20", amountCents: 0 },
        { id: "303-2026-2", model: "303", period: "2T 2026", dueDate: "2026-07-20", amountCents: 1 },
      ],
      socialSecurityFees: ["2026-09", "2026-10", "2026-11", "2026-12"].map((month) => ({ month, feeCents: 30_000 })),
    });
    expect(r.warnings).toContain("Tu saldo es del 12/10/2026; desde entonces vencieron el modelo 130 del 3T 2026, el modelo 303 del 3T 2026 y la cuota de autónomos de octubre y noviembre: si ya los pagaste, actualiza el saldo para que la previsión parta de la cifra real.");
    // Lo vencido antes de hoy no entra en la serie.
    expect(r.result.movements.filter((m) => m.kind === "impuesto")).toEqual([]);
    expect(r.result.movements.filter((m) => m.kind === "cuota").map((m) => m.key)).toEqual(["cuota:2026-12"]);
    // Con el saldo de hoy no hay aviso.
    expect(calculateCashForecast({ ...BASE, opening: { balanceCents: 1, date: "2026-12-09" } }).warnings.some((w) => w.startsWith("Tu saldo es del"))).toBe(false);
  });

  it("saldo muy antiguo: el aviso cuenta desde `sinceBalanceFrom` y dice que antes hubo más", () => {
    const r = calculateCashForecast({
      ...BASE,
      opening: { balanceCents: 100_000, date: "2021-01-01" },
      sinceBalanceFrom: "2025-12-09",
      taxes: [{ id: "303-2026-3", model: "303", period: "3T 2026", dueDate: "2026-10-20", amountCents: 50_000 }],
      socialSecurityFees: null,
    });
    expect(r.warnings).toContain("Tu saldo es del 01/01/2021: desde el 09/12/2025 vencieron el modelo 303 del 3T 2026, y antes, otros pagos que no hemos revisado. Actualiza el saldo para que la previsión parta de la cifra real.");
    const empty = calculateCashForecast({ ...BASE, opening: { balanceCents: 1, date: "2021-01-01" }, sinceBalanceFrom: "2025-12-09", taxes: [], socialSecurityFees: null });
    expect(empty.warnings.some((w) => w.startsWith("Tu saldo es del 01/01/2021: es tan antiguo"))).toBe(true);
  });

  it("la cuota puede cambiar de un mes a otro (fin de la tarifa plana) y un mes sin cuota no se carga", () => {
    const r = calculateCashForecast({ ...BASE, socialSecurityFees: [{ month: "2026-12", feeCents: 8_000 }, { month: "2027-01", feeCents: 30_265 }] });
    expect(r.result.movements.filter((m) => m.kind === "cuota").map((m) => [m.date, m.amountCents])).toEqual([
      ["2026-12-31", -8_000],
      ["2027-01-29", -30_265],
    ]);
    expect(r.result.totals.socialSecurityCents).toBe(38_265);
    expect(r.assumptions.some((a) => a.includes("tarifa plana mientras dure"))).toBe(true);
    expect(r.assumptions.some((a) => a.includes("entre empresas cuando no se pacta otro"))).toBe(true);
  });

  it("la retención de un pago que cae después del plazo del trimestre no entra en el horizonte", () => {
    const r = calculateCashForecast({ ...BASE, weeks: 4, payables: [{ id: "q", label: "Asesor", issueDate: "2026-12-20", dueDate: "2027-01-05", amountCents: 10_000, withholdingCents: 1_500, withholdingModel: "111" }] });
    // Pago el 05/01/2027 (1T 2027): su 111 vence el 20/04/2027, fuera de 4 semanas.
    expect(r.result.movements.map((m) => m.key)).toContain("pago:q");
    expect(r.result.movements.map((m) => m.key)).not.toContain("retencion:q");
  });

  it("rechaza entradas no válidas", () => {
    expect(() => calculateCashForecast({ ...BASE, opening: { balanceCents: 1, date: "2026-12-10" } })).toThrow();
    expect(() => calculateCashForecast({ ...BASE, weeks: 0 })).toThrow();
    expect(() => calculateCashForecast({ ...BASE, receivables: [{ id: "x", label: "x", issueDate: "2026-13-01", amountCents: 1 }] })).toThrow();
    expect(() => calculateCashForecast({ ...BASE, receivables: [{ id: "x", label: "x", issueDate: "2026-12-01", amountCents: 1.5 }] })).toThrow();
  });
});
