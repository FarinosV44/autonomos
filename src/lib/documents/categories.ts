import type { ExpenseCategory } from "@cuadra/tax-engine";

/**
 * Categorías que propone la lectura con IA de un ticket o factura, y la categoría del motor fiscal a la que equivalen.
 * La deducibilidad NUNCA la decide la IA: sale de `suggestDeductibility` del motor con la categoría equivalente, y el
 * gasto queda «pendiente de revisión» hasta que el usuario la confirma.
 */
export const DOC_CATEGORIES = [
  ["material_oficina", "Material de oficina", "material"],
  ["servicios_profesionales", "Servicios profesionales", "gestoria"],
  ["alquileres", "Alquileres", "alquiler"],
  ["suministros", "Suministros (luz, agua, gas)", "suministros"],
  ["telefonia_internet", "Telefonía e internet", "telefono"],
  ["transporte", "Transporte (tren, avión, taxi, aparcamiento)", "otros"],
  ["combustible", "Combustible", "vehiculo"],
  ["vehiculos", "Vehículos (compra, renting, taller)", "vehiculo"],
  ["seguros", "Seguros", "otros"],
  ["publicidad", "Publicidad y marketing", "publicidad"],
  ["software_suscripciones", "Software y suscripciones", "software"],
  ["formacion", "Formación", "formacion"],
  ["equipos_informaticos", "Equipos informáticos", "equipos"],
  ["cuotas_ss", "Cuotas de la Seguridad Social", "cuota_autonomos"],
  ["gastos_bancarios", "Gastos bancarios (comisiones)", "otros"],
  ["gastos_financieros", "Gastos financieros (intereses)", "otros"],
  ["dietas", "Dietas y comidas", "dietas"],
  ["bienes_inversion", "Bienes de inversión", "equipos"],
  ["otros", "Otros", "otros"],
] as const satisfies ReadonlyArray<readonly [string, string, ExpenseCategory]>;

export type DocCategory = (typeof DOC_CATEGORIES)[number][0];
export const DOC_CATEGORY_KEYS = DOC_CATEGORIES.map((c) => c[0]) as unknown as readonly [DocCategory, ...DocCategory[]];

const BY_KEY = new Map<string, (typeof DOC_CATEGORIES)[number]>(DOC_CATEGORIES.map((c) => [c[0], c]));

export function docCategoryLabel(key: string | null | undefined): string {
  return (key && BY_KEY.get(key)?.[1]) || "Sin clasificar";
}

/** Categoría del motor (la que guarda la factura y entiende `suggestDeductibility`). */
export function engineCategoryFor(key: string | null | undefined): ExpenseCategory {
  return (key && BY_KEY.get(key)?.[2]) || "otros";
}
