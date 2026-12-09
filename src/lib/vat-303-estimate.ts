/**
 * ¿Vale la estimación del 303 del panel para este perfil? El panel calcula el 303 del régimen general con el IVA devengado en
 * la fecha de la factura. Con criterio de caja (el IVA se devenga al cobrar y se deduce al pagar) o en módulos (régimen
 * simplificado del IVA, con otro cálculo) esa cifra no vale: no se estima y se dice por qué. Lo usan «Tu trimestre» y la
 * predicción de tesorería.
 */
export type Vat303Block = "criterio_caja" | "modulos";

export function vat303EstimateBlocked(profile: { vat_regime?: string | null; estimation_mode?: string | null; irpf_regime?: string | null }): Vat303Block | null {
  if (profile.vat_regime === "criterio_caja") return "criterio_caja";
  if (profile.estimation_mode === "modulos" || profile.irpf_regime === "modulos") return "modulos";
  return null;
}

/** Por qué el panel no estima el 303 (texto de «Tu trimestre»). */
export const VAT_303_BLOCK_NOTE: Record<Vat303Block, string> = {
  criterio_caja: "Con criterio de caja el IVA se devenga al cobrar y se deduce al pagar: el panel calcula por fecha de factura y no estima este importe.",
  modulos: "En módulos el IVA suele ir por el régimen simplificado, con otro cálculo: el panel no estima este importe.",
};
