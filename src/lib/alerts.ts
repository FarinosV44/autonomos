import { MAX_ALARM_DAYS } from "@cuadra/tax-engine";

/** Alerta personalizada: «avísame N días antes» de los plazos de un modelo. */
export interface DeadlineAlert {
  model: string;
  days_before: number;
}

/** Antelaciones que ofrece el formulario (0 = el mismo día). */
export const ALERT_CHOICES = [0, 1, 2, 3, 5, 7, 10, 14, 21, 30] as const;

export function isValidAlertDays(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_ALARM_DAYS;
}

/** Diferencia en días naturales entre dos fechas ISO (yyyy-mm-dd), sin zonas horarias. */
export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export interface DueAlert<D> {
  deadline: D;
  /** Días que faltan para el plazo (0 = hoy). */
  daysLeft: number;
  /** Antelación que eligió el usuario. */
  alertDays: number;
}

/**
 * Plazos cuyo aviso ya está activo hoy: faltan como mucho los días elegidos y el plazo no ha pasado.
 * Un modelo sin alerta no genera aviso. Ordenados por fecha.
 */
export function dueAlerts<D extends { date: string; model: string }>(deadlines: readonly D[], alerts: readonly DeadlineAlert[], todayIso: string): DueAlert<D>[] {
  const byModel = new Map(alerts.map((a) => [a.model, a.days_before]));
  const out: DueAlert<D>[] = [];
  for (const d of deadlines) {
    const alertDays = byModel.get(d.model);
    if (alertDays === undefined) continue;
    const daysLeft = daysBetween(todayIso, d.date);
    if (daysLeft >= 0 && daysLeft <= alertDays) out.push({ deadline: d, daysLeft, alertDays });
  }
  return out.sort((a, b) => a.deadline.date.localeCompare(b.deadline.date));
}

/** Mapa modelo → días para los avisos VALARM del .ics. */
export function alarmDaysByModel(alerts: readonly DeadlineAlert[]): Record<string, number> {
  return Object.fromEntries(alerts.filter((a) => isValidAlertDays(a.days_before)).map((a) => [a.model, a.days_before]));
}

export function daysLeftText(daysLeft: number): string {
  if (daysLeft === 0) return "vence hoy";
  if (daysLeft === 1) return "vence mañana";
  return `faltan ${daysLeft} días`;
}
