import type { CashForecastResult, ForecastMovement } from "@cuadra/tax-engine";
import { cents, date, text, toCsv, type CsvCell } from "./csv";

/**
 * Textos y exportación de la predicción de tesorería. Las cifras son del motor (`calculateCashForecast`); aquí solo se
 * nombran y se ordenan para la pantalla y el CSV.
 */
export const KIND_LABEL: Record<ForecastMovement["kind"], string> = {
  cobro: "Cobro",
  pago: "Pago",
  impuesto: "Impuesto",
  retencion: "Retención",
  cuota: "Cuota de autónomos",
};

export const BASIS_LABEL: Record<ForecastMovement["basis"], string> = {
  vencimiento: "Vencimiento de la factura",
  plazo_legal: "Sin vencimiento: se suponen 30 días desde la factura",
  vencido_hoy: "Ya vencido: se supone pagado hoy",
  plazo_fiscal: "Último día del plazo",
  ultimo_dia_habil: "Último día hábil del mes",
};

/** Líneas con el saldo que deja cada una (en el mismo orden que las aplica el motor). */
export function withRunningBalance(r: Pick<CashForecastResult, "movements" | "opening">): Array<ForecastMovement & { balanceCents: number }> {
  let running = r.opening.balanceCents;
  return r.movements.map((m) => {
    running += m.amountCents;
    return { ...m, balanceCents: running };
  });
}

export const CASH_FORECAST_HEADERS = ["Fecha", "Semana (desde)", "Tipo", "Concepto", "Por qué en esa fecha", "Importe", "Saldo previsto", "Motor fiscal"] as const;

/** CSV de la previsión: saldo de partida, una fila por línea con el saldo que deja y, al final, los cobros atrasados (no contados). */
export function cashForecastCsv(r: CashForecastResult, engineVersion: string): string {
  const weekStart = (w: number) => r.weeks[w]?.start ?? null;
  const rows: CsvCell[][] = [
    [date(r.opening.date ?? r.today), date(r.today), text("Saldo de partida"), text(r.opening.assumedZero ? "Sin saldo indicado: se parte de 0" : "Último saldo indicado"), text(null), cents(null), cents(r.opening.balanceCents), text(engineVersion)],
  ];
  for (const m of withRunningBalance(r)) {
    rows.push([date(m.date), date(weekStart(m.week)), text(KIND_LABEL[m.kind]), text(m.label + (m.provisional ? " (provisional)" : "")), text(BASIS_LABEL[m.basis]), cents(m.amountCents), cents(m.balanceCents), text(engineVersion)]);
  }
  for (const o of r.overdueReceivables) {
    rows.push([date(o.expectedDate), text(null), text("Cobro atrasado (no contado)"), text(o.label), text(`${o.daysLate} días de retraso`), cents(o.amountCents), cents(null), text(engineVersion)]);
  }
  return toCsv(CASH_FORECAST_HEADERS, rows);
}
