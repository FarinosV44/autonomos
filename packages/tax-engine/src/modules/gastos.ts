/**
 * Sugerencia determinista de deducibilidad de un gasto por categoría, con el porcentaje, el motivo y el precepto.
 *
 * NO es un dictamen: es la regla general que la norma o el criterio prudente asignan a cada tipo de gasto, para
 * que el cliente confirme o corrija con un clic. Cada sugerencia dice de dónde sale su porcentaje (`basis`):
 *  - «norma»: lo fija un precepto (p. ej. el 30 % de los suministros de la vivienda afecta, art. 30.2.5.ª b LIRPF);
 *  - «presuncion»: lo presume la ley salvo prueba en contrario (p. ej. el 50 % del vehículo en el IVA, art. 95.Tres.2.ª LIVA);
 *  - «criterio»: no hay porcentaje legal; es una estimación prudente que el cliente debe poder justificar.
 * Sin regla para la categoría (o sin los datos que exige), `status` es «review»: no se sugiere nada.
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

export const DeductibilityInputSchema = z.object({
  /** Categoría del gasto (una de EXPENSE_CATEGORY_KEYS; cualquier otra o ausente → sin sugerencia). */
  category: z.string().max(60).nullish(),
  /** Porcentaje de la vivienda habitual afecto a la actividad (m² dedicados / m² totales × 100). Necesario en suministros de la vivienda. */
  homeOfficePercent: z.number().min(0).max(100).optional(),
  /** Vehículo de uso exclusivo para la actividad (o de los supuestos del art. 22.4 RIRPF). Sin indicar se asume uso mixto. */
  vehicleExclusive: z.boolean().optional(),
});
export type DeductibilityInput = z.input<typeof DeductibilityInputSchema>;

export type DeductibilityStatus = "deductible" | "partial" | "not_deductible" | "review";
export type DeductibilityBasis = "norma" | "presuncion" | "criterio";

export interface DeductibilitySuggestion {
  engineVersion: string;
  category: string | null;
  status: DeductibilityStatus;
  /** Porcentaje deducible (0-100, hasta dos decimales); null si no hay sugerencia. */
  percentage: number | null;
  basis: DeductibilityBasis | null;
  /** Una frase con el motivo del porcentaje. */
  reason: string;
  /** Condiciones que el cliente debe cumplir o poder acreditar. */
  conditions: string[];
  /** Advertencia de riesgo si procede (p. ej. uso mixto en un turismo). */
  caution: string | null;
  /** Preceptos con el artículo concreto en `reference`. */
  citations: LegalSource[];
}

const cite = (id: "LIRPF" | "RIRPF" | "LIVA" | "LIS", reference: string): LegalSource => ({ ...SOURCES[id], reference });

const GENERAL: LegalSource[] = [cite("LIRPF", "Art. 28.1 (el rendimiento neto se determina con las reglas del Impuesto sobre Sociedades: gasto vinculado a la actividad, justificado y registrado)"), cite("RIRPF", "Art. 30 (reglas para determinar el rendimiento neto en estimación directa)")];
const GENERAL_CONDITIONS = ["Tiene que ser un gasto de la actividad y estar justificado con factura completa.", "Debe estar registrado en el libro de gastos."];

function general(category: ExpenseCategory, reason: string, extra: string[] = [], citations: LegalSource[] = GENERAL): DeductibilitySuggestion {
  return { engineVersion: ENGINE_VERSION, category, status: "deductible", percentage: 100, basis: "norma", reason, conditions: [...GENERAL_CONDITIONS, ...extra], caution: null, citations };
}

function none(category: string | null, reason: string): DeductibilitySuggestion {
  return { engineVersion: ENGINE_VERSION, category, status: "review", percentage: null, basis: null, reason, conditions: [], caution: null, citations: [] };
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
    case "equipos":
      return general(
        "equipos",
        "Equipos informáticos de la actividad: se deducen mediante la amortización (en estimación directa simplificada, hasta el 26 % anual de un ordenador); suele registrarse el 100 % del gasto y se reparte en años.",
        ["Si cada unidad nueva cuesta 300 € o menos, puede haber libertad de amortización hasta 25.000 € al año."],
        [cite("RIRPF", "Art. 30 (amortización según la tabla oficial en estimación directa simplificada)"), cite("LIS", "Art. 12.3.e (libertad de amortización de elementos nuevos de escaso valor)")],
      );
    case "vehiculo": {
      const citations = [
        cite("RIRPF", "Art. 22.4 (un turismo solo es elemento afecto si se usa exclusivamente para la actividad, salvo transporte de mercancías o viajeros, enseñanza de conductores, representantes o agentes comerciales y cesión de uso habitual y onerosa)"),
        cite("LIVA", "Art. 95.Tres.2.ª (se presume afecto el 50 % del vehículo en el IVA) y art. 95.Cuatro (combustible y reparaciones siguen al vehículo)"),
      ];
      if (i.vehicleExclusive) {
        return { engineVersion: ENGINE_VERSION, category, status: "deductible", percentage: 100, basis: "norma", reason: "Vehículo de uso exclusivo para la actividad (o de los supuestos del art. 22.4 del Reglamento del IRPF): deducible al 100 %.", conditions: [...GENERAL_CONDITIONS, "Debes poder probar que no lo usas para fines privados."], caution: null, citations };
      }
      return {
        engineVersion: ENGINE_VERSION,
        category,
        status: "partial",
        percentage: VEHICLE_VAT_PRESUMPTION,
        basis: "presuncion",
        reason: "En el IVA se presume afecto el 50 % del vehículo (art. 95.Tres.2.ª de la Ley del IVA). Con uso mixto sugerimos el 50 %.",
        conditions: [...GENERAL_CONDITIONS, "Guarda la prueba del uso real (agenda, rutas, kilómetros)."],
        caution: "En el IRPF un turismo de uso mixto solo es deducible si el uso privado es accesorio: Hacienda puede regularizarlo. Si lo usas solo para trabajar, cámbialo al 100 %; si no puedes demostrarlo, no lo dedujas.",
        citations,
      };
    }
    case "telefono":
      return {
        engineVersion: ENGINE_VERSION,
        category,
        status: "partial",
        percentage: MIXED_USE_PRUDENT,
        basis: "criterio",
        reason: "Teléfono móvil e internet de uso mixto: no hay un porcentaje legal. Sugerimos el 50 % como estimación prudente.",
        conditions: [...GENERAL_CONDITIONS, "Si la línea es solo para la actividad, cámbialo al 100 %."],
        caution: "La norma solo admite el uso privado accesorio y notoriamente irrelevante: el porcentaje es una estimación tuya que debes poder justificar.",
        citations: [cite("RIRPF", "Art. 22.2 y 22.4 (elementos afectos y uso privado accesorio)"), cite("LIRPF", "Arts. 28 y 29 (gasto vinculado a la actividad y elementos afectos)")],
      };
    case "dietas":
      return {
        engineVersion: ENGINE_VERSION,
        category,
        status: "deductible",
        percentage: 100,
        basis: "norma",
        reason: `Manutención del propio autónomo en la actividad: deducible hasta ${DIETAS_PER_DAY.spainNoOvernight} € al día sin pernoctar (${DIETAS_PER_DAY.spainOvernight} € pernoctando) en España.`,
        conditions: [
          "El gasto se hace en un establecimiento de restauración u hostelería y se paga con un medio electrónico.",
          `Límite diario: ${DIETAS_PER_DAY.spainNoOvernight} € (${DIETAS_PER_DAY.abroadNoOvernight} € en el extranjero) sin pernoctar; ${DIETAS_PER_DAY.spainOvernight} € (${DIETAS_PER_DAY.abroadOvernight} € en el extranjero) pernoctando.`,
        ],
        caution: "El exceso sobre el límite diario no es deducible. Las comidas con clientes siguen otro tratamiento (atenciones a clientes, con tope del 1 % de la cifra de negocios): no uses esta sugerencia para ellas.",
        citations: [
          cite("LIRPF", "Art. 30.2.5.ª c) (gastos de manutención del propio autónomo)"),
          cite("RIRPF", "Art. 9.A.3.a) (importes diarios de manutención)"),
        ],
      };
    case "suministros_vivienda": {
      const citations = [cite("LIRPF", "Art. 30.2.5.ª b) (suministros de la vivienda habitual afecta: el 30 % de la proporción de metros cuadrados dedicados a la actividad)")];
      if (i.homeOfficePercent === undefined || i.homeOfficePercent <= 0) {
        return { ...none(category, "Indica qué porcentaje de tu vivienda dedicas a la actividad (metros cuadrados de la zona de trabajo entre los totales) para calcular el 30 % deducible."), citations };
      }
      const pct = new D(HOME_SUPPLIES_RATE).times(i.homeOfficePercent).div(100).toDecimalPlaces(2, D.ROUND_HALF_UP).toNumber();
      return {
        engineVersion: ENGINE_VERSION,
        category,
        status: pct >= 100 ? "deductible" : "partial",
        percentage: pct,
        basis: "norma",
        reason: `Suministros de la vivienda habitual afecta: el ${HOME_SUPPLIES_RATE} % de la proporción afecta (${i.homeOfficePercent} % de la vivienda) = ${pct} %.`,
        conditions: [...GENERAL_CONDITIONS, "La parte de la vivienda es tu vivienda habitual y la dedicas a la actividad.", "El titular de los suministros eres tú."],
        caution: "El IVA de estos suministros tiene un tratamiento propio (uso mixto): consulta a un asesor antes de deducirlo.",
        citations,
      };
    }
    default:
      return none(category, category === "otros" ? "Para «Otros» no hay una regla general: revisa si el gasto está vinculado a la actividad." : "Sin categoría no podemos sugerir un porcentaje.");
  }
}
