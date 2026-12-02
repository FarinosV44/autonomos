import { cents, text, toCsv, type CsvCell } from "./csv";
import { PARAMETER_STATUS_LABEL, type AnnualModel, AnnualParty, AnnualSheet, PartyField } from "./annual-sheet";

/**
 * CSV de una hoja anual (390, 347, 190 o 180): UTF-8 con BOM, «;», coma decimal y protección frente a fórmulas (todo el texto
 * pasa por `csvText`: un nombre de contraparte como «=HYPERLINK(…)» sale como texto). Es una hoja para copiar o revisar:
 * NO es el fichero de importación de la AEAT (sus diseños de registro son de ancho fijo y no se generan aquí).
 * Las cifras ya vienen del motor en la hoja; aquí solo se serializan.
 */
const eurosToCents = (v: number) => Math.round(v * 100);

const meta = (s: AnnualSheet): CsvCell[] => [text(s.model), text(String(s.year)), text(PARAMETER_STATUS_LABEL[s.parameterStatus]), text(s.engineVersion), text(s.rulesetVersion)];
const META_HEADERS = ["Modelo", "Ejercicio", "Parámetros", "Motor fiscal", "Conjunto de reglas"];

function box390(s: AnnualSheet): string {
  const headers = [...META_HEADERS, "Casilla", "Concepto", "Importe", "Casilla contrastada con la AEAT", "Facturas"];
  const rows = s.boxes.map((b) => [...meta(s), text(b.verified === false ? "sin número contrastado" : b.casilla), text(b.concept), cents(eurosToCents(b.value)), text(b.verified === false ? "no verificado" : "sí"), text(String(b.invoiceCount))]);
  return toCsv(headers, rows);
}

const field = (p: AnnualParty, label: string): PartyField | undefined => p.fields.find((f) => f.label === label);
const fText = (p: AnnualParty, label: string): CsvCell => text(field(p, label)?.text ?? null);
const fCents = (p: AnnualParty, label: string): CsvCell => cents(field(p, label)?.cents ?? null);
const q = (p: AnnualParty, i: number): CsvCell => cents(p.quarters ? p.quarters[i] : null);

const COLUMNS: Record<Exclude<AnnualModel, "390">, { headers: string[]; row: (p: AnnualParty) => CsvCell[] }> = {
  "347": {
    headers: ["NIF", "Nombre", "Clave", "Importe anual (con IVA)", "1T (con IVA)", "2T (con IVA)", "3T (con IVA)", "4T (con IVA)"],
    row: (p) => [text(p.taxId), text(p.name), fText(p, "Clave"), fCents(p, "Importe anual (con IVA)"), q(p, 0), q(p, 1), q(p, 2), q(p, 3)],
  },
  "190": {
    headers: ["NIF", "Nombre", "Clave", "Subclave", "Percepciones íntegras (sin IVA)", "Retenciones", "Retención 1T", "Retención 2T", "Retención 3T", "Retención 4T"],
    row: (p) => [text(p.taxId), text(p.name), fText(p, "Clave"), fText(p, "Subclave"), fCents(p, "Percepciones íntegras (sin IVA)"), fCents(p, "Retenciones"), q(p, 0), q(p, 1), q(p, 2), q(p, 3)],
  },
  "180": {
    headers: ["NIF", "Nombre", "Modalidad", "Base de la retención (sin IVA)", "Retenciones", "Retención 1T", "Retención 2T", "Retención 3T", "Retención 4T"],
    row: (p) => [text(p.taxId), text(p.name), fText(p, "Modalidad"), fCents(p, "Base de la retención (sin IVA)"), fCents(p, "Retenciones"), q(p, 0), q(p, 1), q(p, 2), q(p, 3)],
  },
};

function parties(s: AnnualSheet, model: Exclude<AnnualModel, "390">): string {
  const cols = COLUMNS[model];
  const headers = [...META_HEADERS, "Sección", ...cols.headers, "Entra en la presentación", "Estado del NIF", "Avisos"];
  const rows: CsvCell[][] = [];
  for (const sec of s.sections) {
    for (const p of sec.parties) {
      rows.push([...meta(s), text(sec.title), ...cols.row(p), text(p.included ? "sí" : "no"), text(p.taxIdState), text(p.issues.join(" | "))]);
    }
  }
  return toCsv(headers, rows);
}

export function annualSheetCsv(s: AnnualSheet): string {
  return s.model === "390" ? box390(s) : parties(s, s.model);
}
