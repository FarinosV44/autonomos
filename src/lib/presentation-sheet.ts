/**
 * Hoja de presentación casilla a casilla (modelos 303, 130, 111 y 115): tipos y textos fijos. Las CIFRAS salen del
 * motor fiscal (`src/server/presentation.ts`); aquí solo hay nombres de casilla, conceptos y los pasos para rellenar
 * el modelo en la Sede electrónica. Los nombres y el número de casilla se contrastaron con las instrucciones de la
 * AEAT (303 de 2026 verificado el 01/12/2026; 130, 111 y 115 con las fuentes del motor): no se citan nombres de
 * pantalla ni de botón de la Sede porque cambian, solo el número de casilla.
 */

export const SHEET_MODELS = ["303", "130", "111", "115"] as const;
export type SheetModel = (typeof SHEET_MODELS)[number];

export const isSheetModel = (v: string | undefined): v is SheetModel => SHEET_MODELS.includes(v as SheetModel);

export type BoxKind = "money" | "percent" | "count";
/** «escribir»: la rellenas tú; «auto»: la Sede la calcula sola (compárala con la hoja); «prerrellena»: viene puesta. */
export type BoxEntry = "escribir" | "auto" | "prerrellena";

/** Factura que explica una cifra (para «sale de estas N facturas»). */
export interface SheetInvoiceRef {
  id: string;
  date: string;
  who: string;
  number: string | null;
  /** Importe de la factura que alimenta la casilla, en céntimos. */
  amountCents: number;
  /** Importe de la factura entera si la casilla solo recoge una parte (gasto de uso mixto); si no, null. */
  fullAmountCents: number | null;
  /** Matiz corto («Deducible 50 %», «Retención 15 %»). */
  note: string | null;
  /** Enlace propio si no es una factura (p. ej. la amortización de un bien); por defecto, la ficha de la factura. */
  href?: string;
}

export interface SheetBox {
  /** Identificador único de la fila si no hay número de casilla contrastado (hoja anual del 390). */
  id?: string;
  /** false: el número de casilla o su papel no se han podido contrastar con las instrucciones de la AEAT (se muestra «sin contrastar»). */
  verified?: boolean;
  casilla: string;
  concept: string;
  kind: BoxKind;
  value: number;
  /** Texto para pegar en la Sede: coma decimal y sin separador de miles. */
  copy: string;
  entry: BoxEntry;
  /** Cómo se obtiene si no sale de facturas («casilla 27 − casilla 45»). */
  formula: string | null;
  hint: string | null;
  /** Total de facturas que alimentan la casilla (puede ser mayor que `invoices.length`, que se acota). */
  invoiceCount: number;
  invoices: SheetInvoiceRef[];
}

export interface SheetStep {
  text: string;
}

export interface Sheet {
  model: SheetModel;
  title: string;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  /** Importe final del modelo, con su etiqueta. */
  result: { label: string; amount: number } | null;
  dueDate: string | null;
  boxes: SheetBox[];
  warnings: string[];
  /** Criterios aplicados (periodo de las retenciones, bienes de inversión…). */
  assumptions: string[];
  steps: SheetStep[];
  /** Enlaces oficiales: procedimiento de la Sede e instrucciones. */
  links: { label: string; url: string }[];
  /** Este modelo no procede para el perfil (p. ej. 130 en módulos): motivo. */
  notApplicable: string | null;
  engineVersion: string;
  rulesetVersion: string;
}

/** Importe o recuento para pegarlo en la Sede: coma decimal, sin separador de miles. */
export function copyText(value: number, kind: BoxKind): string {
  if (kind === "count") return String(Math.round(value));
  const s = value.toFixed(2).replace(".", ",");
  return kind === "percent" ? s.replace(/,00$/, "").replace(/(,\d)0$/, "$1") : s;
}

export const MODEL_TITLE: Record<SheetModel, string> = {
  "303": "IVA trimestral",
  "130": "Pago fraccionado del IRPF",
  "111": "Retenciones de profesionales",
  "115": "Retenciones por alquiler de local",
};

/** Concepto de cada casilla (número de la hoja oficial del modelo). */
export const BOX_CONCEPTS: Record<SheetModel, Record<string, { concept: string; entry: BoxEntry; kind?: BoxKind; formula?: string; hint?: string }>> = {
  "303": {
    "01": { concept: "IVA devengado al 4 %: base imponible", entry: "escribir" },
    "02": { concept: "IVA devengado al 4 %: tipo", entry: "prerrellena", kind: "percent" },
    "03": { concept: "IVA devengado al 4 %: cuota", entry: "auto", hint: "La Sede la calcula sola. Si difiere en céntimos, usa esta cifra: es la suma de las cuotas de tus facturas." },
    "04": { concept: "IVA devengado al 10 %: base imponible", entry: "escribir" },
    "05": { concept: "IVA devengado al 10 %: tipo", entry: "prerrellena", kind: "percent" },
    "06": { concept: "IVA devengado al 10 %: cuota", entry: "auto", hint: "La Sede la calcula sola. Si difiere en céntimos, usa esta cifra: es la suma de las cuotas de tus facturas." },
    "07": { concept: "IVA devengado al 21 %: base imponible", entry: "escribir" },
    "08": { concept: "IVA devengado al 21 %: tipo", entry: "prerrellena", kind: "percent" },
    "09": { concept: "IVA devengado al 21 %: cuota", entry: "auto", hint: "La Sede la calcula sola. Si difiere en céntimos, usa esta cifra: es la suma de las cuotas de tus facturas." },
    "27": { concept: "Total cuota devengada", entry: "auto", formula: "Suma de las cuotas devengadas (03 + 06 + 09)" },
    "28": { concept: "IVA deducible, operaciones interiores corrientes: base", entry: "escribir", hint: "Solo la parte deducible de tus gastos." },
    "29": { concept: "IVA deducible, operaciones interiores corrientes: cuota", entry: "escribir", hint: "Solo la cuota deducible: en los gastos de uso mixto, la parte que has confirmado." },
    "30": { concept: "IVA deducible, bienes de inversión: base", entry: "escribir", hint: "Equipos de más de 3.005,06 € (art. 108 LIVA)." },
    "31": { concept: "IVA deducible, bienes de inversión: cuota", entry: "escribir" },
    "45": { concept: "Total a deducir", entry: "auto", formula: "Suma del IVA deducible (29 + 31)" },
    "46": { concept: "Resultado de la autoliquidación, régimen general", entry: "auto", formula: "Casilla 27 − casilla 45" },
    "64": { concept: "Suma de resultados", entry: "auto", formula: "Casilla 46 (sin régimen simplificado)" },
    "65": { concept: "Porcentaje del volumen de operaciones en territorio común", entry: "prerrellena", kind: "percent", hint: "100 salvo que operes también en País Vasco o Navarra." },
    "66": { concept: "Atribuible a la Administración del Estado", entry: "auto", formula: "Casilla 64 × casilla 65 / 100" },
    "78": { concept: "Cuotas a compensar de periodos anteriores aplicadas en este periodo", entry: "escribir", hint: "Solo si arrastras cuotas a compensar de trimestres anteriores: el panel no las conoce." },
    "69": { concept: "Resultado", entry: "auto", formula: "Casilla 66 − casilla 78" },
    "71": { concept: "Resultado de la liquidación", entry: "auto", formula: "Casilla 69 (sin autoliquidación anterior)" },
  },
  "130": {
    "01": { concept: "Ingresos computables: acumulados desde el 1 de enero", entry: "escribir" },
    "02": { concept: "Gastos fiscalmente deducibles: acumulados desde el 1 de enero", entry: "escribir", hint: "Solo la parte deducible de tus gastos (incluida la cuota de autónomos si la has registrado)." },
    "03": { concept: "Rendimiento neto", entry: "auto", formula: "Casilla 01 − casilla 02" },
    "04": { concept: "Porcentaje del rendimiento neto", entry: "auto", formula: "20 % de la casilla 03 (8 % con la reducción de Ceuta, Melilla o La Palma)" },
    "05": { concept: "A deducir: pagos fraccionados de trimestres anteriores", entry: "escribir", hint: "Suma de lo ingresado en los 130 anteriores del mismo año." },
    "06": { concept: "A deducir: retenciones e ingresos a cuenta", entry: "escribir", hint: "Retenciones que te han practicado tus clientes, acumuladas." },
    "07": { concept: "Pago fraccionado previo", entry: "auto", formula: "Casilla 04 − casilla 05 − casilla 06" },
    "12": { concept: "Total liquidación", entry: "auto", formula: "Casilla 07 (si es negativa, cero)" },
    "13": { concept: "Minoración por rendimientos bajos (art. 110.3.c RIRPF)", entry: "escribir" },
    "14": { concept: "Diferencia", entry: "auto", formula: "Casilla 12 − casilla 13" },
    "15": { concept: "A deducir: resultados negativos de trimestres anteriores", entry: "escribir" },
    "17": { concept: "Total (diferencia menos resultados negativos anteriores)", entry: "auto", formula: "Casilla 14 − casilla 15 (− casilla 16 si aplicas la deducción por vivienda, que el panel no calcula)" },
    "19": { concept: "Resultado de la autoliquidación", entry: "auto", formula: "Casilla 17 (sin autoliquidación anterior)" },
  },
  "111": {
    "01": { concept: "Perceptores de rendimientos del trabajo (nóminas)", entry: "escribir", kind: "count", hint: "No sale de facturas: pon el número de trabajadores a los que has pagado nóminas." },
    "02": { concept: "Importe de las percepciones del trabajo", entry: "escribir", hint: "No sale de facturas: lo da tu programa de nóminas." },
    "03": { concept: "Retenciones sobre rendimientos del trabajo", entry: "escribir", hint: "No sale de facturas: lo da tu programa de nóminas." },
    "07": { concept: "Perceptores de actividades profesionales", entry: "escribir", kind: "count", hint: "Profesionales distintos (por NIF) a los que has pagado con retención." },
    "08": { concept: "Importe de las contraprestaciones a profesionales", entry: "escribir", hint: "Suma de las bases (sin IVA) de las facturas con retención." },
    "09": { concept: "Retenciones sobre actividades profesionales", entry: "escribir", hint: "Suma de las retenciones que has practicado en esas facturas." },
    "28": { concept: "Suma de retenciones e ingresos a cuenta", entry: "auto", formula: "Casilla 03 + casilla 09" },
    "29": { concept: "Resultado de autoliquidaciones anteriores (complementaria)", entry: "escribir" },
    "30": { concept: "Resultado de la autoliquidación", entry: "auto", formula: "Casilla 28 − casilla 29" },
  },
  "115": {
    "01": { concept: "Número de perceptores (arrendadores)", entry: "escribir", kind: "count", hint: "Arrendadores distintos (por NIF) a los que has pagado con retención." },
    "02": { concept: "Base de las retenciones e ingresos a cuenta", entry: "escribir", hint: "Suma de las bases (sin IVA) de las facturas de alquiler con retención." },
    "03": { concept: "Retenciones e ingresos a cuenta", entry: "escribir", hint: "Suma de las retenciones que has practicado en esas facturas." },
    "04": { concept: "Resultado de autoliquidaciones anteriores (complementaria)", entry: "escribir" },
    "05": { concept: "Resultado a ingresar", entry: "auto", formula: "Casilla 03 − casilla 04" },
  },
};

/** Pasos para rellenar el modelo en la Sede. Orientativos: se guía por el número de casilla, no por el nombre de las pantallas. */
export const SHEET_STEPS: Record<SheetModel, SheetStep[]> = {
  "303": [
    { text: "Entra en la Sede electrónica de la AEAT, modelo 303, con certificado, Cl@ve o el sistema que uses." },
    { text: "Elige el ejercicio y el periodo (1T a 4T) de esta hoja." },
    { text: "En las casillas de IVA devengado (01 a 09) escribe las bases de esta hoja. Las cuotas las calcula la Sede: compáralas con las de la hoja." },
    { text: "En las casillas de IVA deducible escribe la base y la cuota deducibles (28 y 29) y, si las tienes, las de bienes de inversión (31)." },
    { text: "Comprueba que el resultado de la liquidación (71) coincide con el de esta hoja. Si no coincide, repasa tus facturas antes de presentar." },
    { text: "Elige cómo pagas (domiciliación, NRC o a compensar) y presenta. Guarda el justificante." },
  ],
  "130": [
    { text: "Entra en la Sede electrónica de la AEAT, modelo 130, con certificado, Cl@ve o el sistema que uses." },
    { text: "Elige el ejercicio y el trimestre. Todas las cifras de esta hoja son acumuladas desde el 1 de enero." },
    { text: "Escribe los ingresos (01) y los gastos (02) acumulados. La Sede calcula el rendimiento neto (03) y el 20 % (04)." },
    { text: "En «a deducir» escribe los pagos de los 130 anteriores (05) y las retenciones acumuladas (06)." },
    { text: "Comprueba que el resultado (19) coincide con el de esta hoja y presenta eligiendo la forma de pago." },
  ],
  "111": [
    { text: "Entra en la Sede electrónica de la AEAT, modelo 111, con certificado, Cl@ve o el sistema que uses." },
    { text: "Elige el ejercicio y el trimestre de esta hoja." },
    { text: "Si pagas nóminas, escribe las casillas 01 a 03 con los datos de tu programa de nóminas (no salen de las facturas)." },
    { text: "En las actividades profesionales escribe el número de profesionales (07), la base (08) y las retenciones (09) de esta hoja." },
    { text: "Comprueba que el resultado (30) coincide con el de esta hoja y presenta eligiendo la forma de pago." },
  ],
  "115": [
    { text: "Entra en la Sede electrónica de la AEAT, modelo 115, con certificado, Cl@ve o el sistema que uses." },
    { text: "Elige el ejercicio y el trimestre de esta hoja." },
    { text: "Escribe el número de arrendadores (01), la base (02) y las retenciones (03) de esta hoja." },
    { text: "Comprueba que el resultado (05) coincide con el de esta hoja y presenta eligiendo la forma de pago." },
  ],
};
