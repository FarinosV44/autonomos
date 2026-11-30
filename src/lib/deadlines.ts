import { buildCalendar, type Deadline } from "@cuadra/tax-engine";
import { madridIso } from "./madrid-date";

/** Años que cubre el calendario del motor (CalendarInputSchema). */
const CALENDAR_YEARS = { min: 2025, max: 2027 };

/**
 * Próximos plazos de un modelo desde el calendario fiscal del motor (nunca fechas escritas a mano).
 * Mira el año en curso y el siguiente porque el 4T y los resúmenes anuales vencen en enero y febrero.
 */
export function upcomingDeadlines(model: string, today = madridIso(), count = 4): Deadline[] {
  const year = Number(today.slice(0, 4));
  return [year, year + 1]
    .filter((y) => y >= CALENDAR_YEARS.min && y <= CALENDAR_YEARS.max)
    .flatMap((y) => buildCalendar({ year: y, vat: true, operations3005: true, employees: true, rentsPremises: true, irpfRegime: model === "131" ? "modulos" : "directa" }).deadlines)
    .filter((d) => d.model === model && d.date >= today)
    .slice(0, count);
}
