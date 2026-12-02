/**
 * Sugerencia determinista de deducibilidad de un gasto por categoría, con el porcentaje, el motivo y el precepto.
 *
 * NO es un dictamen: es la regla general que la norma o el criterio prudente asignan a cada tipo de gasto, para
 * que el cliente confirme o corrija. Devuelve DOS porcentajes porque el IRPF y el IVA no siempre coinciden:
 *  - `irpfPercentage`: parte del gasto que reduce el rendimiento (modelo 130 y renta); `null` si no es un gasto del
 *    trimestre (p. ej. un equipo que se amortiza);
 *  - `ivaPercentage`: parte del IVA soportado que se deduce en el 303 (p. ej. 50 % del vehículo por la presunción del
 *    art. 95.Tres.2.ª LIVA, aunque el IRPF sea 0 %).
 * Cada sugerencia dice de dónde sale su porcentaje (`basis`): «norma» (lo fija un precepto), «presuncion» (lo presume la
 * ley salvo prueba en contrario) o «criterio» (estimación prudente que el cliente debe poder justificar). Sin regla para
 * la categoría (o sin los datos que exige), `status` es «review» y no se sugiere nada.
 * `requiresIndividualConfirmation` marca los gastos que dependen de un hecho que solo el cliente conoce (uso exclusivo,
 * amortización, límites diarios): no deben confirmarse en bloque ni con un clic sin leer la advertencia.
 *
 * Los preceptos se tomaron del BOE el 30/11/2026 (los mismos que cita la guía pública de gastos deducibles). Todo
 * porcentaje se calcula con decimal.js. No depende de los parámetros del ejercicio: las reglas son estables.
 */
import { z } from "zod";
import { ENGINE_VERSION } from "../core";
import { D } from "../money";
import { SOURCES } from "../sources";
import type { LegalSource } from "../types";

/** Categorías de gasto que reconoce el formulario del área privada. */
export const EXPENSE_CATEGORY_KEYS = [
  "material",
  "software",
  "equipos",
  "gestoria",
  "alquiler",
  "suministros",
  "suministros_vivienda",
  "telefono",
  "vehiculo",
  "dietas",
  "formacion",
  "publicidad",
  "cuota_autonomos",
  "otros",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORY_KEYS)[number];

/** Porcentaje del art. 30.2.5.ª b) LIRPF sobre la proporción de la vivienda afecta (suministros). */
export const HOME_SUPPLIES_RATE = 30;
/** Presunción de afectación del vehículo en el IVA, art. 95.Tres.2.ª LIVA. */
export const VEHICLE_VAT_PRESUMPTION = 50;
/** Estimación prudente para teléfono e internet de uso mixto (sin porcentaje legal). */
export const MIXED_USE_PRUDENT = 50;
/** Dietas diarias exentas del art. 9.A.3.a) RIRPF aplicables a la manutención del autónomo (€/día): España sin / con pernocta; extranjero sin / con pernocta. */
export const DIETAS_PER_DAY = { spainNoOvernight: 26.67, abroadNoOvernight: 48.08, spainOvernight: 53.34, abroadOvernight: 91.35 } as const;
/** Libertad de amortización de elementos nuevos de escaso valor: hasta 300 € por unidad (art. 12.3.e LIS). */
export const SMALL_ASSET_CENTS = 30_000;
/** Un bien de inversión en el IVA es el de valor de adquisición superior a 3.005,06 € por unidad (art. 108 LIVA). */
export const INVESTMENT_GOOD_CENTS = 300_506;

/** ¿Es un bien de inversión a efectos del IVA (casillas 30 y 31 del 303)? Se aplica a equipos con base superior a 3.005,06 €. */
export function isInvestmentGood(category: string | null | undefined, baseCents: number): boolean {
  return category === "equipos" && baseCents > INVESTMENT_GOOD_CENTS;
}

export const DeductibilityInputSchema = z.object({
  /** Categoría del gasto (una de EXPENSE_CATEGORY_KEYS; cualquier otra o ausente → sin sugerencia). */
  category: z.string().max(60).nullish(),
  /** Porcentaje de la vivienda habitual afecto a la actividad (m² dedicados / m² totales × 100). Necesario en suministros de la vivienda. */
  homeOfficePercent: z.number().min(0).max(100).optional(),
  /** Vehículo de uso exclusivo para la actividad (o de los supuestos del art. 22.4 RIRPF). Sin indicar se asume uso mixto. */
  vehicleExclusive: z.boolean().optional(),
  /** Base imponible del gasto en céntimos (equipos: libertad de amortización y bien de inversión; dietas: tope diario). */
  baseCents: z.number().int().min(0).max(1e10).optional(),
  /** Dietas: días a los que corresponde el gasto, si pernoctó y si fue en el extranjero (para aplicar el tope diario). */
  mealDays: z.number().int().min(1).max(366).optional(),
  mealOvernight: z.boolean().optional(),
  mealAbroad: z.boolean().optional(),
});
export type DeductibilityInput = z.input<typeof DeductibilityInputSchema>;

export type DeductibilityStatus = "deductible" | "partial" | "not_deductible" | "review";
export type DeductibilityBasis = "norma" | "presuncion" | "criterio";

export interface DeductibilitySuggestion {
  engineVersion: string;
  category: string | null;
  /** Según el IRPF: deducible (100), parcial, no deducible (0) o «review» (sin sugerencia o no es gasto del trimestre). */
  status: DeductibilityStatus;
  /** Igual que `irpfPercentage` (se conserva por compatibilidad). */
  percentage: number | null;
  /** % del gasto que reduce el rendimiento del IRPF (0-100, hasta dos decimales); null si no hay sugerencia o no es gasto del trimestre. */
  irpfPercentage: number | null;
  /** % del IVA soportado que se deduce (0-100); null si no hay sugerencia. */
  ivaPercentage: number | null;
  basis: DeductibilityBasis | null;
  /** Una frase con el motivo del porcentaje. */
  reason: string;
  /** Condiciones que el cliente debe cumplir o poder acreditar. */
  conditions: string[];
  /** Advertencia de riesgo si procede (p. ej. uso mixto en un turismo). */
  caution: string | null;
  /** Depende de un hecho que solo conoce el cliente: confirmar uno a uno y con la advertencia a la vista. */
  requiresIndividualConfirmation: boolean;
  /** Se deduce por amortización, no como gasto íntegro del trimestre. */
  amortization: boolean;
  /** Bien de inversión del IVA (casillas 30 y 31 del 303, no 28 y 29). */
  investmentGood: boolean;
  /** Preceptos con el artículo concreto en `reference`. */
  citations: LegalSource[];
}

const cite = (id: "LIRPF" | "RIRPF" | "LIVA" | "LIS", reference: string): LegalSource => ({ ...SOURCES[id], reference });

const GENERAL: LegalSource[] = [cite("LIRPF", "Art. 28.1 (el rendimiento neto se determina con las reglas del Impuesto sobre Sociedades: gasto vinculado a la actividad, justificado y registrado)"), cite("RIRPF", "Art. 30 (reglas para determinar el rendimiento neto en estimación directa)")];
const GENERAL_CONDITIONS = ["Tiene que ser un gasto de la actividad y estar justificado con factura completa.", "Debe estar registrado en el libro de gastos."];

function statusOf(irpf: number | null): DeductibilityStatus {
  if (irpf === null) return "review";
  if (irpf >= 100) return "deductible";
  if (irpf <= 0) return "not_deductible";
  return "partial";
}

interface Parts {
  category: string | null;
  irpf: number | null;
  iva: number | null;
  basis: DeductibilityBasis | null;
  reason: string;
  conditions?: string[];
  caution?: string | null;
  individual?: boolean;
  amortization?: boolean;
  investment?: boolean;
  citations?: LegalSource[];
}

function make(p: Parts): DeductibilitySuggestion {
  return {
    engineVersion: ENGINE_VERSION,
    category: p.category,
    status: statusOf(p.irpf),
    percentage: p.irpf,
    irpfPercentage: p.irpf,
    ivaPercentage: p.iva,
    basis: p.basis,
    reason: p.reason,
    conditions: p.conditions ?? [],
    caution: p.caution ?? null,
    requiresIndividualConfirmation: p.individual ?? false,
    amortization: p.amortization ?? false,
    investmentGood: p.investment ?? false,
    citations: p.citations ?? [],
  };
}

function general(category: ExpenseCategory, reason: string, extra: string[] = [], citations: LegalSource[] = GENERAL): DeductibilitySuggestion {
  return make({ category, irpf: 100, iva: 100, basis: "norma", reason, conditions: [...GENERAL_CONDITIONS, ...extra], citations });
}

function none(category: string | null, reason: string, citations: LegalSource[] = []): DeductibilitySuggestion {
  return make({ category, irpf: null, iva: null, basis: null, reason, citations });
}

/** Sugerencia de deducibilidad de un gasto. Función pura: la misma entrada da siempre la misma salida. */
export function suggestDeductibility(raw: DeductibilityInput): DeductibilitySuggestion {
  const i = DeductibilityInputSchema.parse(raw);
  const category = i.category ?? null;
  switch (category as ExpenseCategory | null) {
    case "material":
      return general("material", "Material y suministros de oficina de la actividad: gasto deducible al 100 %.");
    case "software":
      return general("software", "Software y suscripciones que usas para trabajar: gasto deducible al 100 %.");
    case "gestoria":
      return general("gestoria", "Gestoría y servicios profesionales vinculados a la actividad: gasto deducible al 100 %.");
    case "publicidad":
      return general("publicidad", "Publicidad y marketing de la actividad: gasto deducible al 100 %.");
    case "formacion":
      return general("formacion", "Formación vinculada a tu actividad: gasto deducible al 100 % si está justificada.", ["La formación tiene que estar relacionada con la actividad que ejerces."]);
    case "cuota_autonomos":
      return general("cuota_autonomos", "Las cotizaciones del titular al RETA son gasto de la actividad: deducibles al 100 %.", [], [
        cite("LIRPF", "Art. 30.2.1.ª (la cuota del RETA es gasto por la regla general; solo las mutualidades tienen un límite propio)"),
      ]);
    case "alquiler":
      return general("alquiler", "Alquiler de un local afecto a la actividad: gasto deducible al 100 %.", [
        "El local se usa para la actividad (no es tu vivienda).",
        "Si retienes el 19 % al arrendador, debes presentar el modelo 115.",
      ]);
    case "suministros":
      return general("suministros", "Luz, agua e internet del local o de la oficina de la actividad: gasto deducible al 100 %.", [
        "Si es el suministro de tu vivienda, usa «Suministros de la vivienda»: solo se deduce una parte.",
      ]);
    case "equipos": {
      const citations = [cite("RIRPF", "Art. 30 (amortización según la tabla oficial en estimación directa simplificada)"), cite("LIS", "Art. 12.3.e (libertad de amortización de elementos nuevos de escaso valor)"), cite("LIVA", "Art. 108 (bienes de inversión: valor de adquisición superior a 3.005,06 €)")];
      const investment = i.baseCents !== undefined && i.baseCents > INVESTMENT_GOOD_CENTS;
      if (i.baseCents !== undefined && i.baseCents <= SMALL_ASSET_CENTS) {
        return make({
          category,
          irpf: 100,
          iva: 100,
          basis: "norma",
          reason: "Equipo nuevo de 300 € o menos por unidad: libertad de amortización, se deduce entero en el año (hasta 25.000 € al año en total).",
          conditions: [...GENERAL_CONDITIONS, "El importe de 300 € es por unidad: si la factura incluye varias unidades, cada una debe valer 300 € o menos.", "Elemento nuevo, afecto a la actividad."],
          individual: true,
          citations,
        });
      }
      return make({
        category,
        irpf: null,
        iva: 100,
        basis: "norma",
        reason: investment
          ? "Bien de inversión (más de 3.005,06 €): su IRPF se deduce por amortización en varios años, no como gasto del trimestre, y su IVA va a las casillas 30 y 31 del 303 con regularización posterior."
          : "Equipo informático de más de 300 € por unidad (o de importe no indicado): se deduce por amortización (en estimación directa simplificada, hasta el 26 % anual de un ordenador; en la normal, el 25 %), no como gasto entero del trimestre.",
        conditions: [...GENERAL_CONDITIONS, "Da de alta el bien en Informes → Amortizaciones y vincula su factura: el 130 y la renta cuentan su amortización y la factura deja de contar como gasto corriente."],
        caution: "Si cada unidad cuesta más de 300 €, no lo cuentes entero como gasto del trimestre: regístralo como bien amortizable (el cuadro de amortización lo calcula el motor).",
        individual: true,
        amortization: true,
        investment,
        citations,
      });
    }
    case "vehiculo": {
      const citations = [
        cite("RIRPF", "Art. 22.4 (un turismo solo es elemento afecto si se usa exclusivamente para la actividad, salvo transporte de mercancías o viajeros, enseñanza de conductores, representantes o agentes comerciales y cesión de uso habitual y onerosa)"),
        cite("LIVA", "Art. 95.Tres.2.ª (se presume afecto el 50 % del vehículo en el IVA) y art. 95.Cuatro (combustible y reparaciones siguen al vehículo)"),
      ];
      if (i.vehicleExclusive) {
        return make({ category, irpf: 100, iva: 100, basis: "norma", reason: "Vehículo de uso exclusivo para la actividad (o de los supuestos del art. 22.4 del Reglamento del IRPF): deducible al 100 % en IRPF e IVA.", conditions: [...GENERAL_CONDITIONS, "Debes poder probar que no lo usas para fines privados."], caution: "Si no puedes demostrar el uso exclusivo, Hacienda puede regularizarlo.", individual: true, citations });
      }
      return make({
        category,
        irpf: 0,
        iva: VEHICLE_VAT_PRESUMPTION,
        basis: "presuncion",
        reason: "Vehículo de uso mixto: en el IVA se presume afecto el 50 % (art. 95.Tres.2.ª de la Ley del IVA); en el IRPF un turismo que no se usa exclusivamente para la actividad no es deducible (art. 22.4 del Reglamento): 0 %.",
        conditions: [...GENERAL_CONDITIONS, "Guarda la prueba del uso real (agenda, rutas, kilómetros) del 50 % del IVA."],
        caution: "Si usas el vehículo solo para trabajar (o es uno de los supuestos del art. 22.4), cámbialo al 100 % en IRPF e IVA; si no puedes demostrarlo, el 0 % de IRPF es lo prudente.",
        individual: true,
        citations,
      });
    }
    case "telefono":
      return make({
        category,
        irpf: MIXED_USE_PRUDENT,
        iva: MIXED_USE_PRUDENT,
        basis: "criterio",
        reason: "Teléfono móvil e internet de uso mixto: no hay un porcentaje legal. Sugerimos el 50 % como estimación prudente.",
        conditions: [...GENERAL_CONDITIONS, "Si la línea es solo para la actividad, cámbialo al 100 %."],
        caution: "La norma solo admite el uso privado accesorio y notoriamente irrelevante: el porcentaje es una estimación tuya que debes poder justificar.",
        individual: true,
        citations: [cite("RIRPF", "Art. 22.2 y 22.4 (elementos afectos y uso privado accesorio)"), cite("LIRPF", "Arts. 28 y 29 (gasto vinculado a la actividad y elementos afectos)")],
      });
    case "dietas": {
      const citations = [cite("LIRPF", "Art. 30.2.5.ª c) (gastos de manutención del propio autónomo)"), cite("RIRPF", "Art. 9.A.3.a) (importes diarios de manutención)")];
      const limit = i.mealAbroad ? (i.mealOvernight ? DIETAS_PER_DAY.abroadOvernight : DIETAS_PER_DAY.abroadNoOvernight) : i.mealOvernight ? DIETAS_PER_DAY.spainOvernight : DIETAS_PER_DAY.spainNoOvernight;
      const conditions = [
        "El gasto se hace en un establecimiento de restauración u hostelería y se paga con un medio electrónico.",
        `Límite diario: ${DIETAS_PER_DAY.spainNoOvernight} € (${DIETAS_PER_DAY.abroadNoOvernight} € en el extranjero) sin pernoctar; ${DIETAS_PER_DAY.spainOvernight} € (${DIETAS_PER_DAY.abroadOvernight} € en el extranjero) pernoctando.`,
      ];
      const caution = "El exceso sobre el límite diario no es deducible. Las comidas con clientes siguen otro tratamiento (atenciones a clientes, con tope del 1 % de la cifra de negocios): no uses esta sugerencia para ellas.";
      if (i.baseCents !== undefined && i.mealDays !== undefined && i.baseCents > 0) {
        const capCents = new D(limit).times(100).times(i.mealDays);
        const pct = capCents.gte(i.baseCents) ? 100 : capCents.div(i.baseCents).times(100).toDecimalPlaces(2, D.ROUND_HALF_UP).toNumber();
        return make({
          category,
          irpf: pct,
          iva: pct,
          basis: "norma",
          reason: pct >= 100 ? `Manutención del autónomo dentro del límite diario (${limit} € × ${i.mealDays} ${i.mealDays === 1 ? "día" : "días"}).` : `Manutención por encima del límite diario (${limit} € × ${i.mealDays} ${i.mealDays === 1 ? "día" : "días"}): solo es deducible esa parte, el ${pct} %.`,
          conditions,
          caution,
          individual: true,
          citations,
        });
      }
      return make({
        category,
        irpf: 100,
        iva: 100,
        basis: "norma",
        reason: `Manutención del propio autónomo en la actividad: deducible hasta ${DIETAS_PER_DAY.spainNoOvernight} € al día sin pernoctar (${DIETAS_PER_DAY.spainOvernight} € pernoctando) en España. Sin saber los días, el motor no puede aplicar el tope: se sugiere el 100 % y debes recortarlo si lo superas.`,
        conditions,
        caution,
        individual: true,
        citations,
      });
    }
    case "suministros_vivienda": {
      const citations = [cite("LIRPF", "Art. 30.2.5.ª b) (suministros de la vivienda habitual afecta: el 30 % de la proporción de metros cuadrados dedicados a la actividad)")];
      if (i.homeOfficePercent === undefined || i.homeOfficePercent <= 0) {
        return none(category, "Indica qué porcentaje de tu vivienda dedicas a la actividad (metros cuadrados de la zona de trabajo entre los totales) para calcular el 30 % deducible.", citations);
      }
      const pct = new D(HOME_SUPPLIES_RATE).times(i.homeOfficePercent).div(100).toDecimalPlaces(2, D.ROUND_HALF_UP).toNumber();
      return make({
        category,
        irpf: pct,
        iva: pct,
        basis: "norma",
        reason: `Suministros de la vivienda habitual afecta: el ${HOME_SUPPLIES_RATE} % de la proporción afecta (${i.homeOfficePercent} % de la vivienda) = ${pct} %.`,
        conditions: [...GENERAL_CONDITIONS, "La parte de la vivienda es tu vivienda habitual y la dedicas a la actividad.", "El titular de los suministros eres tú."],
        caution: "El IVA de estos suministros tiene un tratamiento propio (uso mixto): consulta a un asesor antes de deducirlo.",
        citations,
      });
    }
    default:
      return none(category, category === "otros" ? "Para «Otros» no hay una regla general: revisa si el gasto está vinculado a la actividad." : "Sin categoría no podemos sugerir un porcentaje.");
  }
}
