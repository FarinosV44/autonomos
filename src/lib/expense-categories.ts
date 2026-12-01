import type { ExpenseCategory } from "@cuadra/tax-engine";

/** Categorías de gasto del formulario (la clave es la que reconoce `suggestDeductibility` del motor). */
export const EXPENSE_CATEGORIES: ReadonlyArray<readonly [ExpenseCategory, string]> = [
  ["material", "Material y suministros de oficina"],
  ["software", "Software y suscripciones"],
  ["equipos", "Equipos informáticos"],
  ["gestoria", "Gestoría y servicios profesionales"],
  ["alquiler", "Alquiler de local"],
  ["suministros", "Luz, agua e internet del local"],
  ["suministros_vivienda", "Suministros de la vivienda donde trabajas"],
  ["telefono", "Teléfono móvil e internet móvil"],
  ["vehiculo", "Vehículo y desplazamientos"],
  ["dietas", "Comidas y dietas (las tuyas)"],
  ["formacion", "Formación"],
  ["publicidad", "Publicidad y marketing"],
  ["cuota_autonomos", "Cuota de autónomos"],
  ["otros", "Otros"],
];

const LABELS = new Map<string, string>(EXPENSE_CATEGORIES);
export const categoryLabel = (key: string | null | undefined): string => (key ? (LABELS.get(key) ?? key) : "Sin categoría");
