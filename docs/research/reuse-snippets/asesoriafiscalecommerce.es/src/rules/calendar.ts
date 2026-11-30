/**
 * Calendario fiscal del vendedor online (issue #24). Reglas generales de plazos en España para
 * régimen general y ejercicio natural; no cubre regímenes especiales ni grandes empresas (303
 * mensual, SII). Si el último día cae en sábado, domingo o festivo nacional, se pasa al siguiente
 * hábil. Los festivos autonómicos y locales no se tienen en cuenta: el resultado es orientativo.
 * Cualquier cambio de criterio sube CALENDAR_VERSION.
 */
export const CALENDAR_VERSION = "2026.11-c1";

export type Entity = "autonomo" | "sociedad";

export type CalendarInput = {
  entity: Entity;
  /** Ventas a distancia en la UE por encima del umbral, declaradas por la OSS. */
  oss: boolean;
  /** Importaciones de hasta 150 € declaradas por el IOSS. */
  ioss: boolean;
  /** Entregas o adquisiciones intracomunitarias, incluidos traslados de stock propio (349). */
  intraEu: boolean;
  /** Obligado a Intrastat por superar el umbral estadístico. */
  intrastat: boolean;
  /** Trabajadores o profesionales con retención. */
  employees: boolean;
};

export type Deadline = {
  key: string;
  date: string; // AAAA-MM-DD, ya trasladado al siguiente día hábil
  model: string;
  title: string;
  period: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Domingo de Pascua (algoritmo anónimo gregoriano). */
function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
}

/** Festivos nacionales comunes a todas las comunidades, incluido Viernes Santo. */
function nationalHolidays(y: number): Set<string> {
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

const monthName = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Trimestre q (1-4) del año y: el 4T vence el 30 de enero; el resto, el día 20 del mes siguiente. */
function quarterly(y: number, q: number, model: string, title: string, last4T = 30): Deadline {
  const due = q === 4 ? iso(y + 1, 1, last4T) : iso(y, q * 3 + 1, 20);
  return { key: `${model}-${y}-${q}`, date: nextBusinessDay(due), model, title, period: `${q}T ${y}` };
}

function forYearOfPeriods(y: number, input: CalendarInput): Deadline[] {
  const out: Deadline[] = [];
  for (let q = 1; q <= 4; q++) {
    out.push(quarterly(y, q, "303", "IVA trimestral"));
    if (input.entity === "autonomo") out.push(quarterly(y, q, "130", "Pago fraccionado del IRPF"));
    if (input.intraEu) out.push(quarterly(y, q, "349", "Declaración de operaciones intracomunitarias"));
    if (input.employees) out.push(quarterly(y, q, "111", "Retenciones de trabajadores y profesionales", 20));
    if (input.oss) {
      const [dy, dm] = q === 4 ? [y + 1, 1] : [y, q * 3 + 1];
      out.push({ key: `oss-${y}-${q}`, date: nextBusinessDay(iso(dy, dm, lastDay(dy, dm))), model: "369", title: "Ventanilla única OSS", period: `${q}T ${y}` });
    }
  }
  for (let m = 1; m <= 12; m++) {
    const [dy, dm] = m === 12 ? [y + 1, 1] : [y, m + 1];
    const period = `${monthName[m - 1]} ${y}`;
    if (input.ioss) out.push({ key: `ioss-${y}-${m}`, date: nextBusinessDay(iso(dy, dm, lastDay(dy, dm))), model: "369", title: "Ventanilla única de importación IOSS", period });
    if (input.intrastat) out.push({ key: `intrastat-${y}-${m}`, date: nextBusinessDay(iso(dy, dm, 12)), model: "Intrastat", title: "Declaración estadística Intrastat", period });
  }
  out.push({ key: `390-${y}`, date: nextBusinessDay(iso(y + 1, 1, 30)), model: "390", title: "Resumen anual del IVA", period: `${y}` });
  if (input.employees) out.push({ key: `190-${y}`, date: nextBusinessDay(iso(y + 1, 1, 31)), model: "190", title: "Resumen anual de retenciones", period: `${y}` });
  if (input.entity === "sociedad") {
    out.push({ key: `200-${y - 1}`, date: nextBusinessDay(iso(y, 7, 25)), model: "200", title: "Impuesto sobre Sociedades", period: `${y - 1}` });
    for (const m of [4, 10, 12]) out.push({ key: `202-${y}-${m}`, date: nextBusinessDay(iso(y, m, 20)), model: "202", title: "Pago fraccionado del Impuesto sobre Sociedades", period: `${monthName[m - 1]} ${y}` });
  } else {
    out.push({ key: `100-${y - 1}`, date: nextBusinessDay(iso(y, 6, 30)), model: "100", title: "Declaración de la renta", period: `${y - 1}` });
  }
  return out;
}

/** Plazos que vencen dentro del año natural `year`, ordenados por fecha. */
export function buildCalendar(year: number, input: CalendarInput): Deadline[] {
  const seen = new Set<string>();
  return [...forYearOfPeriods(year - 1, input), ...forYearOfPeriods(year, input)]
    .filter((d) => d.date.startsWith(`${year}-`))
    .filter((d) => (seen.has(d.key) ? false : (seen.add(d.key), true)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.model.localeCompare(b.model));
}

const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

/** Pliega líneas a 75 caracteres (RFC 5545). */
function fold(line: string): string {
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73) parts.push((i ? " " : "") + line.slice(i, i + 73));
  return parts.join("\r\n");
}

/** Calendario .ics con un evento de día completo por plazo. `stamp` fijo para que sea reproducible. */
export function toIcs(list: Deadline[], stamp: string): string {
  const dtstamp = stamp.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//EXAMPLE//Calendario fiscal//ES", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Calendario fiscal"];
  for (const d of list) {
    const next = new Date(`${d.date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${d.key}@example.invalid`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${d.date.replace(/-/g, "")}`,
      `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, "")}`,
      fold(`SUMMARY:${icsEscape(`${/^\d/.test(d.model) ? "Modelo " : ""}${d.model} · ${d.title} (${d.period})`)}`),
      fold(`DESCRIPTION:${icsEscape("Último día orientativo. Comprueba festivos autonómicos y el calendario del contribuyente de la Agencia Tributaria.")}`),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
