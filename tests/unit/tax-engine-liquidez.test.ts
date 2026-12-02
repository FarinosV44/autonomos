import { describe, expect, it } from "vitest";
import { ENGINE_VERSION, analyzePayables, calculateLiquidity, calculateMoneySplit, explainResult } from "./engine-under-test";

/**
 * Liquidez real (#21) y pagos pendientes (#22). Los importes están calculados a mano.
 */
const base = {
  fiscalYear: 2026 as const,
  balance: 20_000,
  balanceDate: "2026-12-01",
  today: "2026-12-02",
  haciendaTotal: 7_500,
  profitYtd: 31_000,
  cashEstimate: 19_000,
};

describe("calculateLiquidity: saldo frente a beneficio y reserva", () => {
  it("el dinero libre es el saldo menos la reserva fiscal (cálculo a mano)", () => {
    const r = calculateLiquidity(base);
    // 20.000 - 7.500 = 12.500
    expect(r.result.free).toBe(12_500);
    expect(r.result.haciendaReserve).toBe(7_500);
    expect(r.result.haciendaSharePercent).toBe(37.5);
    expect(r.result.coverage).toBe("holgada");
    expect(r.result.shortfall).toBe(0);
    expect(r.result.profitYtd).toBe(31_000);
    // El saldo se compara con el dinero estimado con facturas: 20.000 - 19.000
    expect(r.result.estimateGap).toBe(1_000);
    expect(r.engineVersion).toBe(ENGINE_VERSION);
    expect(r.sources.map((s) => s.id)).toEqual(expect.arrayContaining(["LIVA", "LIRPF"]));
    expect(r.breakdown.map((s) => s.ruleId)).toEqual(["LIQ.SALDO", "LIQ.RESERVA", "LIQ.LIBRE", "LIQ.DIFERENCIA"]);
  });

  it("los pagos pendientes a proveedores no son tuyos y las facturas por cobrar suman al cobrarse", () => {
    const r = calculateLiquidity({ ...base, pendingPayables: 1_210, pendingReceivables: 3_025, socialSecurityMonthlyFee: 300 });
    // 20.000 - 7.500 - 1.210 = 11.290; tras la cuota 10.990; al cobrar 11.290 + 3.025 = 14.315
    expect(r.result.free).toBe(11_290);
    expect(r.result.freeAfterSocialSecurity).toBe(10_990);
    expect(r.result.freeWhenCollected).toBe(14_315);
    expect(r.result.payables).toBe(1_210);
    expect(r.result.toCollect).toBe(3_025);
  });

  it("con un saldo que no cubre lo que se debe avisa y dice cuánto falta", () => {
    const r = calculateLiquidity({ ...base, balance: 5_000, cashEstimate: 5_000 });
    expect(r.result.free).toBe(-2_500);
    expect(r.result.shortfall).toBe(2_500);
    expect(r.result.coverage).toBe("insuficiente");
    expect(r.warnings.some((w) => w.includes("faltan 2.500,00 €"))).toBe(true);
  });

  it("cubre lo que se debe pero no la próxima cuota de autónomos: cobertura justa", () => {
    const r = calculateLiquidity({ ...base, balance: 7_700, cashEstimate: 7_700, socialSecurityMonthlyFee: 300 });
    expect(r.result.free).toBe(200);
    expect(r.result.freeAfterSocialSecurity).toBe(-100);
    expect(r.result.coverage).toBe("justa");
  });

  it("una cuenta en descubierto es válida y la reserva sigue siendo de Hacienda", () => {
    const r = calculateLiquidity({ ...base, balance: -300, cashEstimate: 0 });
    expect(r.result.free).toBe(-7_800);
    expect(r.result.haciendaSharePercent).toBe(0);
    expect(r.result.coverage).toBe("insuficiente");
  });

  it("avisa de un saldo desfasado (más de 30 días) y de una diferencia grande con las facturas", () => {
    const old = calculateLiquidity({ ...base, balanceDate: "2026-10-01" });
    expect(old.result.balanceAgeDays).toBe(62);
    expect(old.result.stale).toBe(true);
    expect(old.warnings.some((w) => w.includes("62 días"))).toBe(true);
    expect(calculateLiquidity({ ...base, balanceDate: "2026-11-02" }).result.stale).toBe(false); // 30 días: aún vale
    const gap = calculateLiquidity({ ...base, cashEstimate: 28_000 });
    expect(gap.result.estimateGap).toBe(-8_000);
    expect(gap.result.gapIsLarge).toBe(true);
    // Un saldo MAYOR que lo estimado no avisa: la estimación no incluye el saldo a 1 de enero (ahorros previos).
    const savings = calculateLiquidity({ ...base, cashEstimate: 12_000 });
    expect(savings.result.estimateGap).toBe(8_000);
    expect(savings.result.gapIsLarge).toBe(false);
    // Una diferencia pequeña (menos de 100 €) nunca avisa.
    expect(calculateLiquidity({ ...base, balance: 120, cashEstimate: 40, haciendaTotal: 0, profitYtd: 0 }).result.gapIsLarge).toBe(false);
  });

  it("la retención de un gasto aún sin pagar se aparta para Hacienda: el dinero libre no cambia al pagarlo (cálculo a mano)", () => {
    // Gasto de 1.000 € + 21 % IVA con 15 % de retención: al proveedor 1.060 €, a Hacienda 150 € cuando se pague.
    const before = calculateLiquidity({ ...base, pendingPayables: 1_060, pendingWithholdings: 150 });
    expect(before.result.haciendaReserve).toBe(7_650);
    expect(before.result.free).toBe(20_000 - 7_650 - 1_060); // 11.290
    // Pagado: el saldo baja 1.060 y la retención pasa a la reserva del 111 (haciendaTotal).
    const after = calculateLiquidity({ ...base, balance: 20_000 - 1_060, haciendaTotal: 7_650 });
    expect(after.result.free).toBe(before.result.free);
    expect(explainResult(before).every((x) => x !== null)).toBe(true);
  });

  it("rechaza fechas futuras o mal formadas e importes fuera de rango", () => {
    expect(() => calculateLiquidity({ ...base, balanceDate: "2026-12-03" })).toThrow();
    expect(() => calculateLiquidity({ ...base, balanceDate: "2026-13-01" })).toThrow();
    expect(() => calculateLiquidity({ ...base, balance: 1e9 })).toThrow();
    expect(() => calculateLiquidity({ ...base, haciendaTotal: -1 })).toThrow();
    expect(() => calculateLiquidity({ ...base, balance: Number.NaN })).toThrow();
  });

  it("es determinista y cada cifra del desglose tiene su explicación", () => {
    const a = calculateLiquidity({ ...base, pendingPayables: 100, pendingReceivables: 200, socialSecurityMonthlyFee: 50 });
    const b = calculateLiquidity({ ...base, pendingPayables: 100, pendingReceivables: 200, socialSecurityMonthlyFee: 50 });
    expect(a).toEqual(b);
    expect(a.breakdown.length).toBe(7);
    expect(explainResult(a).every((x) => x !== null)).toBe(true);
  });
});

describe("calculateMoneySplit con gastos pendientes de pago", () => {
  const input = { fiscalYear: 2026 as const, collectedToDate: 12_100, paidToDate: 2_420, vatToReserve: 1_000, irpfToReserve: 1_500, modelo130ThisQuarter: 500 };

  it("sin pagos pendientes no cambia nada (compatibilidad)", () => {
    const r = calculateMoneySplit(input).result;
    expect(r.pendingPayment).toBe(0);
    // 12.100 - 2.420 = 9.680; Hacienda 1.000 + 1.500 = 2.500; tuyo 7.180
    expect(r.cashEstimate).toBe(9_680);
    expect(r.yours).toBe(7_180);
  });

  it("un gasto sin pagar sigue en la cuenta (sube el dinero estimado) pero no es tuyo", () => {
    const r = calculateMoneySplit({ ...input, pendingPaymentToDate: 1_210 });
    expect(r.result.cashEstimate).toBe(10_890);
    expect(r.result.pendingPayment).toBe(1_210);
    expect(r.result.haciendaTotal).toBe(2_500);
    // Lo tuyo no cambia: 10.890 - 2.500 - 1.210 = 7.180
    expect(r.result.yours).toBe(7_180);
    expect(r.breakdown.some((s) => s.ruleId === "SPLIT.PENDIENTE_PAGO")).toBe(true);
    expect(explainResult(r).every((x) => x !== null)).toBe(true);
  });
});

describe("analyzePayables: retenciones de gastos pendientes", () => {
  it("suma la retención solo de los pendientes", () => {
    const r = analyzePayables({
      today: "2026-12-02",
      entries: [
        { id: "a", issueDate: "2026-11-01", paymentStatus: "pending", totalCents: 106_000, withholdingCents: 15_000 },
        { id: "b", issueDate: "2026-11-01", paymentStatus: "paid", totalCents: 106_000, withholdingCents: 15_000 },
        { id: "c", issueDate: "2026-11-01", paymentStatus: "pending", totalCents: 12_100 },
      ],
    });
    expect(r.pendingWithholdingCents).toBe(15_000);
    expect(r.pendingTotalCents).toBe(118_100);
  });
});

describe("analyzePayables: facturas de gastos pendientes de pago", () => {
  const entries = [
    { id: "a", issueDate: "2026-10-01", dueDate: "2026-11-01", paymentStatus: "pending" as const, totalCents: 12_100 },
    { id: "b", issueDate: "2026-11-20", dueDate: "2026-12-05", paymentStatus: "pending" as const, totalCents: 5_000 },
    { id: "c", issueDate: "2026-11-25", dueDate: "2026-12-20", paymentStatus: "pending" as const, totalCents: 700 },
    { id: "d", issueDate: "2026-11-25", dueDate: null, paymentStatus: "pending" as const, totalCents: 300 },
    { id: "e", issueDate: "2026-11-01", dueDate: "2026-11-10", paymentStatus: "paid" as const, totalCents: 9_999 },
    { id: "f", issueDate: "2026-11-01", dueDate: "2026-11-10", paymentStatus: "unknown" as const, totalCents: 9_999 },
  ];

  it("suma los pendientes, marca los vencidos con sus días de retraso y avisa de los que vencen pronto", () => {
    const r = analyzePayables({ entries, today: "2026-12-02" });
    expect(r.pendingCount).toBe(4);
    expect(r.pendingTotalCents).toBe(12_100 + 5_000 + 700 + 300);
    expect(r.overdueIds).toEqual(["a"]);
    expect(r.overdueDays).toEqual({ a: 31 });
    expect(r.overdueTotalCents).toBe(12_100);
    // b vence en 3 días (aviso); c en 18 (no); d no tiene vencimiento (nunca vence)
    expect(r.dueSoonIds).toEqual(["b"]);
    expect(r.dueSoonTotalCents).toBe(5_000);
    expect(r.sources.length).toBeGreaterThan(0);
  });

  it("vence hoy = aún no vencida pero sí «vence pronto»; a los siete días también; a los ocho, no", () => {
    const e = (id: string, due: string) => ({ id, issueDate: "2026-11-01", dueDate: due, paymentStatus: "pending" as const, totalCents: 100 });
    const r = analyzePayables({ entries: [e("hoy", "2026-12-02"), e("siete", "2026-12-09"), e("ocho", "2026-12-10")], today: "2026-12-02" });
    expect(r.overdueIds).toEqual([]);
    expect(r.dueSoonIds).toEqual(["hoy", "siete"]);
  });

  it("sin entradas no hay nada pendiente, y valida el formato", () => {
    expect(analyzePayables({ entries: [], today: "2026-12-02" })).toMatchObject({ pendingCount: 0, pendingTotalCents: 0, overdueCount: 0, dueSoonCount: 0 });
    expect(() => analyzePayables({ entries: [], today: "02/12/2026" })).toThrow();
    expect(() => analyzePayables({ entries: [{ ...entries[0], totalCents: 1.5 }], today: "2026-12-02" })).toThrow();
  });
});
