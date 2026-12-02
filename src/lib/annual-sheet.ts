/**
 * Hoja de presentación de los modelos anuales 390, 347, 190 y 180: tipos y textos fijos. Las CIFRAS salen del motor fiscal
 * (`src/server/annual.ts`); aquí solo hay conceptos de casilla, pasos y avisos. Qué se contrastó con la AEAT el 02/12/2026:
 *  - 390: plazo y casillas 33, 34, 47, 65, 84, 85, 86, 99 y 108 con las instrucciones del ejercicio 2025 (las de 2026 no se han
 *    publicado). Las casillas por tipo de IVA, la «total a deducir» (64) y el papel exacto de 48 a 51 NO se pudieron fijar casilla a
 *    casilla: se marcan «sin contrastar» y no se les inventa número.
 *  - 347: arts. 31 a 34 del RGAT (BOE) y las páginas de la AEAT; la exclusión de las operaciones con retención se apoya en el art. 33.2.i).
 *  - 190: claves y subclaves del diseño de registro del ejercicio 2025. 180: diseño de registro vigente (no tiene clave de percepción).
 */
import type { VerificationStatus } from "@cuadra/tax-engine";
import type { BoxEntry, BoxKind, SheetBox, SheetInvoiceRef, SheetStep } from "./presentation-sheet";

export const ANNUAL_MODELS = ["390", "347", "190", "180"] as const;
export type AnnualModel = (typeof ANNUAL_MODELS)[number];

export const isAnnualModel = (v: string | undefined): v is AnnualModel => ANNUAL_MODELS.includes(v as AnnualModel);

/** Periodo con el que se guarda la presentación anual en `tax_filings` (los trimestrales usan «1T» a «4T»). */
export const ANNUAL_PERIOD = "ANUAL";

export const ANNUAL_TITLE: Record<AnnualModel, string> = {
  "390": "Resumen anual del IVA",
  "347": "Operaciones con terceras personas",
  "190": "Resumen anual de retenciones de profesionales",
  "180": "Resumen anual de retenciones por alquiler",
};

/** Enunciado corto de lo que es cada modelo, para la lista de «Impuestos». */
export const ANNUAL_BLURB: Record<AnnualModel, string> = {
  "390": "Suma de tus cuatro 303: informativo, no se ingresa nada.",
  "347": "Clientes y proveedores con los que superas 3.005,06 € en el año, con su desglose trimestral.",
  "190": "Lo que has retenido a cada profesional durante el año, con su NIF y su clave.",
  "180": "Lo que has retenido a cada arrendador durante el año, con su NIF.",
};

export type TaxIdState = "valid" | "invalid" | "missing";

/** Una cifra de una fila de contraparte, con el texto para pegarla en la Sede. */
export interface PartyField {
  label: string;
  /** Importe en céntimos, o texto (claves, NIF) si no es dinero. */
  cents?: number;
  text?: string;
  /** Texto para pegar: coma decimal y sin separador de miles; null si no procede copiarlo. */
  copy: string | null;
}

/** Contraparte (347) o perceptor (190 y 180) de una hoja anual. */
export interface AnnualParty {
  key: string;
  name: string;
  taxId: string | null;
  taxIdState: TaxIdState;
  /** Etiqueta corta: «Clave B · ventas», «Clave G · subclave 01»… */
  tag: string | null;
  /** Entra en la presentación (347: supera el umbral y tiene NIF válido). */
  included: boolean;
  fields: PartyField[];
  /** Desglose trimestral en céntimos (347: importe con IVA; 190 y 180: retención). */
  quarters: [number, number, number, number] | null;
  quartersLabel: string | null;
  invoiceCount: number;
  invoices: SheetInvoiceRef[];
  issues: string[];
}

export interface AnnualSection {
  id: string;
  title: string;
  description: string | null;
  parties: AnnualParty[];
  /** Hay más filas de las que se muestran. */
  truncated: number;
}

export interface AnnualSummaryItem {
  label: string;
  value: string;
}

export interface AnnualSheet {
  model: AnnualModel;
  title: string;
  year: number;
  /** Los parámetros del ejercicio son provisionales (2027). */
  provisionalYear: boolean;
  /** Estado REAL de los parámetros del ejercicio (2026 está pendiente de verificación final; 2027, provisional). */
  parameterStatus: VerificationStatus;
  /** El ejercicio aún no ha terminado: las cifras cambiarán. */
  yearInProgress: boolean;
  dueDate: string | null;
  /** 390: resultado anual (informativo). */
  result: { label: string; amount: number } | null;
  /** 390: casilla a casilla. */
  boxes: SheetBox[];
  /** 347, 190 y 180: contrapartes o perceptores. */
  sections: AnnualSection[];
  summary: AnnualSummaryItem[];
  /** 190 y 180: cuadre con los modelos trimestrales (111 o 115). */
  reconciliation: { quarter: number; quarterly: number; annual: number }[] | null;
  warnings: string[];
  assumptions: string[];
  limitations: string[];
  steps: SheetStep[];
  links: { label: string; url: string }[];
  notApplicable: string | null;
  engineVersion: string;
  rulesetVersion: string;
  calendarVersion: string;
}

export const PARAMETER_STATUS_LABEL: Record<VerificationStatus, string> = {
  verified: "Verificados",
  pending_verification: "Pendientes de verificación final",
  provisional: "Provisionales (pendientes de publicación)",
};

export const MAX_PARTIES = 200;

/** Concepto de las casillas del 390 (las que constan en las instrucciones del ejercicio 2025) y su estado de contraste. */
export const BOX_390: Record<string, { concept: string; entry: BoxEntry; verified: boolean; kind?: BoxKind; formula?: string; hint?: string }> = {
  "33": { concept: "Total bases de IVA devengado", entry: "escribir", verified: true, hint: "Suma de las bases de todos los tipos: aquí solo el régimen ordinario." },
  "34": { concept: "Total cuotas de IVA devengado", entry: "escribir", verified: true, hint: "Suma de las cuotas de todos los tipos: aquí solo el régimen ordinario." },
  "47": { concept: "Total cuotas de IVA y recargo de equivalencia", entry: "auto", verified: true, formula: "Casilla 34 (sin recargo de equivalencia)" },
  "48": { concept: "IVA deducible en operaciones interiores corrientes: base", entry: "escribir", verified: false, hint: "Las instrucciones dan estas casillas para la base y la cuota deducibles de bienes y servicios corrientes, pero no aclaran si son el total o un tipo concreto: si el formulario te pide la base por tipo, usa las líneas por tipo de arriba." },
  "49": { concept: "IVA deducible en operaciones interiores corrientes: cuota", entry: "escribir", verified: false, hint: "Solo la cuota deducible. Mismo matiz que la casilla 48." },
  "50": { concept: "IVA deducible en bienes de inversión: base", entry: "escribir", verified: false },
  "51": { concept: "IVA deducible en bienes de inversión: cuota", entry: "escribir", verified: false },
  "64": { concept: "Total a deducir", entry: "auto", verified: false, formula: "Cuotas deducibles corrientes (49) + bienes de inversión (51)", hint: "Su número no consta en el texto de las instrucciones que hemos podido leer: se deduce de que el resultado (65) es la diferencia con el devengado." },
  "65": { concept: "Resultado del régimen general", entry: "auto", verified: true, formula: "Casilla 47 − total a deducir" },
  "84": { concept: "Suma de resultados", entry: "auto", verified: true, formula: "Casilla 65 (sin régimen simplificado ni regularización del art. 80.cinco.5.ª)" },
  "85": { concept: "Compensación de cuotas del ejercicio anterior aplicada", entry: "escribir", verified: true, hint: "Suma de la casilla 78 de tus cuatro 303 (cuotas de años anteriores que aplicaste). El panel no conoce tus saldos de años anteriores: aquí va el importe que indicas a mano." },
  "86": { concept: "Resultado de la liquidación anual", entry: "auto", verified: true, formula: "Casilla 84 + casilla 659 − casilla 85 (sin IVA a la importación diferido)", hint: "Es informativa: no se ingresa nada con el 390." },
  "99": { concept: "Volumen de operaciones: operaciones en régimen general", entry: "escribir", verified: true, hint: "Entregas de bienes y servicios del año, sin IVA, de tus facturas emitidas con IVA. Las exentas y no sujetas van en otras casillas (103, 104, 105 o 110)." },
  "108": { concept: "Volumen de operaciones", entry: "auto", verified: true, formula: "99 + 653 + 103 + 104 + 105 + 110 + 100 + 101 + 102 + 125 + 126 + 127 + 128 + 227 + 228 − 106 − 107", hint: "Aquí se suman también tus facturas emitidas al 0 % (exentas o no sujetas por localización): si alguna no lo es, ajusta la cifra." },
};

export const STEPS_ANNUAL: Record<AnnualModel, SheetStep[]> = {
  "390": [
    { text: "Entra en la Sede electrónica de la AEAT, modelo 390, con certificado, Cl@ve o el sistema que uses." },
    { text: "Elige el ejercicio de esta hoja. El 390 es informativo: no se ingresa nada." },
    { text: "En el IVA devengado escribe la base y la cuota de cada tipo (4 %, 10 % y 21 %) de esta hoja. Comprueba que los totales de bases y de cuotas (33 y 34) coinciden." },
    { text: "En el IVA deducible escribe la base y la cuota de las operaciones corrientes y, si las tienes, las de bienes de inversión." },
    { text: "Añade a mano lo que el panel no conoce: compensaciones de años anteriores (85), operaciones exentas o no sujetas del volumen de operaciones y cualquier régimen especial." },
    { text: "Comprueba que el resultado (65 y 86) coincide con la suma de los resultados de tus cuatro 303 y presenta. Guarda el justificante." },
  ],
  "347": [
    { text: "Entra en la Sede electrónica de la AEAT, modelo 347, con certificado, Cl@ve o el sistema que uses." },
    { text: "Elige el ejercicio de esta hoja. Se declara a cada cliente (clave B, ventas) y a cada proveedor (clave A, compras) que supera 3.005,06 € en el año, IVA incluido." },
    { text: "Por cada fila de esta hoja da de alta una contraparte con su NIF, su nombre, la clave, el importe anual y los cuatro importes trimestrales." },
    { text: "Revisa las filas con aviso (sin NIF, NIF inválido o alquiler de local) antes de presentar: sin NIF válido no se puede declarar." },
    { text: "Presenta y guarda el justificante. El 347 es informativo: no se ingresa nada." },
  ],
  "190": [
    { text: "Entra en la Sede electrónica de la AEAT, modelo 190, con certificado, Cl@ve o el sistema que uses." },
    { text: "Elige el ejercicio de esta hoja. Todas las filas son rendimientos de actividades profesionales (clave G)." },
    { text: "Por cada perceptor da de alta un registro con su NIF, su nombre, la clave y la subclave, las percepciones íntegras (sin IVA) y la retención del año." },
    { text: "Añade lo que no sale de facturas: nóminas (clave A), la provincia de cada perceptor y el resto de claves." },
    { text: "Comprueba que los totales por trimestre coinciden con tus cuatro 111 y presenta. Guarda el justificante." },
  ],
  "180": [
    { text: "Entra en la Sede electrónica de la AEAT, modelo 180, con certificado, Cl@ve o el sistema que uses." },
    { text: "Elige el ejercicio de esta hoja. Cada fila es un arrendador con renta dineraria (modalidad 1)." },
    { text: "Por cada arrendador da de alta un registro con su NIF, su nombre, la base (sin IVA) y la retención del año." },
    { text: "Añade lo que la factura no recoge: la situación del inmueble, su referencia catastral y su dirección." },
    { text: "Comprueba que los totales por trimestre coinciden con tus cuatro 115 y presenta. Guarda el justificante." },
  ],
};

/** Crea una referencia de factura para el desplegable de una fila. */
export type { SheetInvoiceRef };

/** Ejercicios que se ofrecen en una hoja anual: los que conoce el motor y ya han empezado (el actual sale con aviso de «sin cerrar»). */
export function annualYears(currentYear: number, supported: readonly number[]): number[] {
  return [...supported].filter((y) => y <= currentYear).sort((a, b) => a - b);
}

/**
 * Ejercicio que se enseña por defecto: hasta el 31 de marzo, el que acaba de cerrarse (sus modelos anuales vencen entre enero y
 * marzo); después, el actual (en curso). Siempre uno de los ofrecidos.
 */
export function defaultAnnualYear(todayIso: string, offered: readonly number[]): number {
  const y = Number(todayIso.slice(0, 4));
  const want = todayIso <= `${y}-03-31` ? y - 1 : y;
  if (offered.includes(want)) return want;
  return offered.length > 0 ? Math.min(Math.max(want, offered[0]), offered[offered.length - 1]) : want;
}

/** `?ejercicio=` validado contra los ofrecidos (cualquier otra cosa se ignora). */
export function parseAnnualYear(raw: string | undefined, offered: readonly number[]): number | null {
  if (!raw || !/^\d{4}$/.test(raw)) return null;
  const y = Number(raw);
  return offered.includes(y) ? y : null;
}
