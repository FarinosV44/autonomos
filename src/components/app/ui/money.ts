const fmt = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" });
const fmtRound = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" });

/**
 * Importe en euros para el área privada: siempre con separador de miles («5.560,80 €», no «5560,80 €»), para que
 * las cifras de una misma pantalla y las columnas de una tabla se lean y se comparen igual. Las calculadoras públicas
 * siguen con `formatEur` (norma de la RAE: sin separador en cuatro cifras).
 */
export function formatMoney(v: number, round = false): string {
  return (round ? fmtRound : fmt).format(v);
}

/** Céntimos a euros formateados. */
export const formatCents = (cents: number | null | undefined): string => (cents == null ? "—" : formatMoney(cents / 100));

/** Fecha ISO (aaaa-mm-dd) como «15/01/2026». */
export const shortDate = (iso: string): string => iso.slice(0, 10).split("-").reverse().join("/");
