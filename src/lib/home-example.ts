import { buildCalendar, calculateAutonomoNetIncome, calculateModelo130, calculateModelo303 } from "@cuadra/tax-engine";
import { madridIso } from "./madrid-date";

/** Perfil de ejemplo de la portada. Se dice siempre que es un ejemplo. */
export const HOME_EXAMPLE = { annualRevenue: 45000, annualExpenses: 3000, region: "valencia" as const, fiscalYear: 2026 as const };

/** Años que cubre el calendario del motor (CalendarInputSchema). */
const CALENDAR_YEARS = { min: 2025, max: 2027 };

export interface DeadlineGroup {
  /** AAAA-MM-DD. */
  date: string;
  models: string[];
  period: string;
}

/**
 * Próximos plazos agrupados por fecha, del calendario del motor (nunca escritos a mano).
 * Con IVA y estimación directa: 303, 130 y el resumen anual 390.
 */
export function nextDeadlineGroups(today = madridIso(), count = 3): DeadlineGroup[] {
  const year = Number(today.slice(0, 4));
  const all = [year, year + 1]
    .filter((y) => y >= CALENDAR_YEARS.min && y <= CALENDAR_YEARS.max)
    .flatMap((y) => buildCalendar({ year: y, vat: true, irpfRegime: "directa" }).deadlines)
    .filter((d) => ["303", "130", "390"].includes(d.model) && d.date >= today);
  const groups = new Map<string, DeadlineGroup>();
  for (const d of all) {
    const g = groups.get(d.date) ?? { date: d.date, models: [], period: d.period };
    if (!g.models.includes(d.model)) g.models.push(d.model);
    groups.set(d.date, g);
  }
  return [...groups.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, count);
}

/**
 * Cifras de ejemplo de la portada (hoy solo se muestra el neto mensual), todas del motor fiscal: neto mensual, y el 130 y el 303 de un
 * trimestre tipo (ingresos y gastos repartidos a partes iguales; la cuota de autónomos cuenta como gasto del 130;
 * gastos con IVA al 21 %).
 */
export function homeExample(today = madridIso()) {
  const e = HOME_EXAMPLE;
  const net = calculateAutonomoNetIncome({ annualRevenue: e.annualRevenue, annualExpenses: e.annualExpenses, region: e.region }).result;
  const m130 = calculateModelo130({
    fiscalYear: e.fiscalYear,
    quarter: 1,
    cumulativeIncome: e.annualRevenue / 4,
    cumulativeExpenses: (e.annualExpenses + net.socialSecurityAnnual) / 4,
  }).result;
  const m303 = calculateModelo303({
    fiscalYear: e.fiscalYear,
    quarter: 1,
    sales: [{ base: e.annualRevenue / 4, rate: 21 }],
    purchases: [{ base: e.annualExpenses / 4, rate: 21 }],
  }).result;
  return {
    netMonthly: net.netIncomeMonthly,
    quarterly130: m130.amountToPay,
    quarterly303: m303.finalResult,
    deadlines: nextDeadlineGroups(today),
  };
}
