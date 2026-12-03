/**
 * Calendario fiscal. Adaptado de asesoriafiscalecommerce.es/src/rules/calendar.ts (código propio
 * del grupo, ver docs/REUSE-AND-LICENSE-AUDIT.md) y ampliado con obligaciones de autónomos.
 * Si el último día cae en sábado, domingo o festivo nacional se pasa al siguiente hábil. Los
 * festivos autonómicos y locales no se tienen en cuenta: resultado orientativo.
 */
import { z } from "zod";
import { src } from "../sources";

/**
 * c4 (02/12/2026): el calendario admite hasta 2028 (los resúmenes anuales de 2027 vencen en enero y febrero de 2028).
 * Las reglas de plazo no cambian; los festivos nacionales de 2027 se contrastaron con la Resolución de 8 de octubre de 2026
 * (BOE-A-2026-21254) y los de 2028 se calculan con la misma regla (sin publicar aún).
 */
export const CALENDAR_VERSION = "2026.12-c4";

export const CalendarInputSchema = z.object({
  year: z.number().int().min(2025).max(2028),
  entity: z.enum(["autonomo", "sociedad"]).default("autonomo"),
  /** Estimación directa (presenta 130), módulos (131) o exento del 130 (profesional con al menos el 70 % con retención). */
  irpfRegime: z.enum(["directa", "modulos", "exento_130"]).default("directa"),
  vat: z.boolean().default(true).describe("Realiza operaciones sujetas a IVA (303/390)"),
  employees: z.boolean().default(false).describe("Paga nóminas o facturas de profesionales con retención (111/190)"),
  rentsPremises: z.boolean().default(false).describe("Alquila un local con retención (115/180)"),
  intraEu: z.boolean().default(false).describe("Operaciones intracomunitarias (349)"),
  operations3005: z.boolean().default(false).describe("Operaciones con un tercero > 3.005,06 € anuales (347)"),
});
export type CalendarInput = z.input<typeof CalendarInputSchema>;

export type Deadline = {
  key: string;
  /** AAAA-MM-DD, ya trasladado al siguiente día hábil. */
  date: string;
  model: string;
  title: string;
  period: string;
  explanation: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Domingo de Pascua (algoritmo anónimo gregoriano). */
function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
}

/** Festivos nacionales comunes a todas las comunidades, incluido Viernes Santo. */
export function nationalHolidays(y: number): Set<string> {
  const goodFriday = easter(y);
  goodFriday.setUTCDate(goodFriday.getUTCDate() - 2);
  return new Set([
    iso(y, 1, 1), iso(y, 1, 6), iso(y, 5, 1), iso(y, 8, 15), iso(y, 10, 12), iso(y, 11, 1), iso(y, 12, 6), iso(y, 12, 8), iso(y, 12, 25),
    goodFriday.toISOString().slice(0, 10),
  ]);
}

export function nextBusinessDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  for (;;) {
    const s = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6 && !nationalHolidays(d.getUTCFullYear()).has(s)) return s;
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

/** Fin de plazo de un trimestral (20 del mes siguiente; 4T el 30 de enero salvo indicación). */
export function quarterDueDate(year: number, q: 1 | 2 | 3 | 4, last4T = 30): string {
  return nextBusinessDay(q === 4 ? iso(year + 1, 1, last4T) : iso(year, q * 3 + 1, 20));
}

const EXPLAIN: Record<string, string> = {
  "303": "Liquidas el IVA que has cobrado a tus clientes menos el IVA deducible de tus gastos.",
  "130": "Adelantas el 20 % de tu beneficio acumulado del año, a cuenta de la renta.",
  "131": "Pago fraccionado del IRPF en estimación objetiva (módulos).",
  "111": "Ingresas las retenciones que has practicado a trabajadores o profesionales.",
  "115": "Ingresas la retención del 19 % que aplicas al alquiler de tu local.",
  "349": "Informas de las operaciones con empresas de otros países de la UE.",
  "390": "Resumen informativo anual del IVA (no se paga nada).",
  "190": "Resumen anual de las retenciones del modelo 111.",
  "180": "Resumen anual de las retenciones por alquiler del modelo 115.",
  "347": "Declaras clientes y proveedores con los que superaste 3.005,06 € en el año.",
  "100": "Declaración anual de la renta: se regulariza todo lo adelantado en el año.",
  "200": "Impuesto sobre Sociedades del ejercicio anterior.",
  "202": "Pago fraccionado del Impuesto sobre Sociedades.",
};

const monthName = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function dl(key: string, date: string, model: string, title: string, period: string): Deadline {
  return { key, date: nextBusinessDay(date), model, title, period, explanation: EXPLAIN[model] ?? "" };
}

function forYearOfPeriods(y: number, i: z.infer<typeof CalendarInputSchema>): Deadline[] {
  const out: Deadline[] = [];
  for (const q of [1, 2, 3, 4] as const) {
    const due = q === 4 ? iso(y + 1, 1, 30) : iso(y, q * 3 + 1, 20);
    const due20 = q === 4 ? iso(y + 1, 1, 20) : due;
    const period = `${q}T ${y}`;
    if (i.vat) out.push(dl(`303-${y}-${q}`, due, "303", "IVA trimestral", period));
    if (i.entity === "autonomo" && i.irpfRegime === "directa") out.push(dl(`130-${y}-${q}`, due, "130", "Pago fraccionado del IRPF", period));
    if (i.entity === "autonomo" && i.irpfRegime === "modulos") out.push(dl(`131-${y}-${q}`, due, "131", "Pago fraccionado del IRPF (módulos)", period));
    if (i.employees) out.push(dl(`111-${y}-${q}`, due20, "111", "Retenciones de trabajadores y profesionales", period));
    if (i.rentsPremises) out.push(dl(`115-${y}-${q}`, due20, "115", "Retenciones por alquiler de local", period));
    if (i.intraEu) out.push(dl(`349-${y}-${q}`, due, "349", "Operaciones intracomunitarias", period));
  }
  if (i.vat) out.push(dl(`390-${y}`, iso(y + 1, 1, 30), "390", "Resumen anual del IVA", `${y}`));
  if (i.employees) out.push(dl(`190-${y}`, iso(y + 1, 1, 31), "190", "Resumen anual de retenciones", `${y}`));
  if (i.rentsPremises) out.push(dl(`180-${y}`, iso(y + 1, 1, 31), "180", "Resumen anual de retenciones por alquiler", `${y}`));
  if (i.operations3005) out.push(dl(`347-${y}`, iso(y + 1, 2, new Date(Date.UTC(y + 1, 2, 0)).getUTCDate()), "347", "Operaciones con terceros", `${y}`));
  if (i.entity === "sociedad") {
    out.push(dl(`200-${y}`, iso(y + 1, 7, 25), "200", "Impuesto sobre Sociedades", `${y}`));
    for (const m of [4, 10, 12]) out.push(dl(`202-${y}-${m}`, iso(y, m, 20), "202", "Pago fraccionado del Impuesto sobre Sociedades", `${monthName[m - 1]} ${y}`));
  }
  out.push(dl(`100-${y}`, iso(y + 1, 6, 30), "100", "Declaración de la renta", `${y}`));
  return out;
}

/** Plazos que vencen dentro del año natural `year`, ordenados por fecha. */
export function buildCalendar(raw: CalendarInput) {
  const i = CalendarInputSchema.parse(raw);
  const seen = new Set<string>();
  const deadlines = [...forYearOfPeriods(i.year - 1, i), ...forYearOfPeriods(i.year, i)]
    .filter((d) => d.date.startsWith(`${i.year}-`))
    .filter((d) => (seen.has(d.key) ? false : (seen.add(d.key), true)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.model.localeCompare(b.model));
  return {
    calendarVersion: CALENDAR_VERSION,
    year: i.year,
    deadlines,
    sources: src("AEAT_CALENDARIO"),
    limitations: [
      "Fechas de fin de plazo orientativas: no incluyen festivos autonómicos ni locales.",
      "Si domicilias el pago, el plazo para presentar con domiciliación termina antes y lo fija cada año la Agencia Tributaria (en 2026: el 15 de abril, julio y octubre en los trimestrales; en enero, el 27 para el 303, el 130 y el 131 y el 15 para el 111 y el 115; en la renta, unos días antes del final de la campaña).",
      "No cubre grandes empresas (declaraciones mensuales, SII) ni regímenes especiales.",
    ],
  };
}

const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
function fold(line: string): string {
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73) parts.push((i ? " " : "") + line.slice(i, i + 73));
  return parts.join("\r\n");
}

export interface IcsOptions {
  /**
   * Avisos (VALARM) por modelo: días de antelación a las 9:00 (hora local del calendario).
   * 0 = el mismo día. Un modelo sin entrada no lleva aviso. Sin opciones el .ics es el de siempre.
   */
  alarmDaysByModel?: Record<string, number>;
}

/** Máximo de días de antelación admitido para un aviso. */
export const MAX_ALARM_DAYS = 60;

/** TRIGGER de un aviso a las 9:00 `days` días antes del plazo (el evento es de día completo y empieza a las 00:00). */
export function alarmTrigger(days: number): string {
  if (!Number.isInteger(days) || days < 0 || days > MAX_ALARM_DAYS) throw new Error("Días de aviso no válidos");
  if (days === 0) return "PT9H";
  return days === 1 ? "-PT15H" : `-P${days - 1}DT15H`;
}

/** Calendario .ics (RFC 5545) con un evento de día completo por plazo. `stamp` fijo para reproducibilidad. */
export function toIcs(list: Deadline[], stamp: string, host = "asesoriafiscaldigital.es", options: IcsOptions = {}): string {
  const dtstamp = stamp.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Asesoria Fiscal Digital//Calendario fiscal//ES", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Calendario fiscal"];
  for (const d of list) {
    const next = new Date(`${d.date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const summary = `${/^\d/.test(d.model) ? "Modelo " : ""}${d.model} · ${d.title} (${d.period})`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${d.key}@${host}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${d.date.replace(/-/g, "")}`,
      `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, "")}`,
      fold(`SUMMARY:${icsEscape(summary)}`),
      fold(`DESCRIPTION:${icsEscape(`${d.explanation} Último día orientativo; comprueba festivos autonómicos.`)}`),
    );
    const days = options.alarmDaysByModel?.[d.model];
    if (days !== undefined) {
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", fold(`DESCRIPTION:${icsEscape(`Recordatorio: ${summary}`)}`), `TRIGGER:${alarmTrigger(days)}`, "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

/**
 * Plazos de los periodos que pertenecen al ejercicio `year` (los trimestrales y anuales de ese año, aunque venzan
 * en el siguiente: 4T, 390, 190, 180, 347 y renta). Ordenados por fecha. Lo usa «Tu año fiscal».
 */
export function periodDeadlines(year: number, raw: CalendarInput): Deadline[] {
  const i = CalendarInputSchema.parse(raw);
  return forYearOfPeriods(year, i).sort((a, b) => a.date.localeCompare(b.date) || a.model.localeCompare(b.model));
}
