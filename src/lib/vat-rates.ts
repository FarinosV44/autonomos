/**
 * Tipos de IVA que el modelo 303 de 2025 y 2026 recoge: 21, 10 y 4 %; el 0 % solo sin cuota.
 * Una factura con otro tipo (p. ej. 5 %) o con 0 % y cuota se queda en el libro registro y en el
 * 130, pero se excluye del 303 y se avisa. Lo usan el panel y la página de libros.
 */
export interface VatRated {
  vat_rate: number;
  vat_cents: number;
}

export function vatRateRecognised(i: VatRated): boolean {
  const r = Number(i.vat_rate);
  return r === 21 || r === 10 || r === 4 || (r === 0 && Number(i.vat_cents) === 0);
}

const fmtRate = (i: VatRated) => (Number(i.vat_rate) === 0 ? "0 % con cuota" : `${Number(i.vat_rate).toLocaleString("es-ES")} %`);

/** Aviso sobre las facturas con tipo de IVA no reconocido, o null si no hay ninguna. */
export function unrecognisedVatWarning(invoices: readonly VatRated[]): string | null {
  const bad = invoices.filter((i) => !vatRateRecognised(i));
  if (bad.length === 0) return null;
  const rates = [...new Set(bad.map(fmtRate))].join(", ");
  const one = bad.length === 1;
  return `${one ? "1 factura tiene" : `${bad.length} facturas tienen`} un tipo de IVA no reconocido (${rates}) y no entra${one ? "" : "n"} en el modelo 303: revísa${one ? "la" : "las"}.`;
}
