import type { InvoiceRow } from "@/server/account";

/** Filtro por estado de /app/facturas: `?filtro=revisar` es el enlace que usan el resumen y los avisos. */
export const FILTROS = { revisar: "pending_review", deducible: "deductible", "no-deducible": "not_deductible" } as const;
export type Filtro = keyof typeof FILTROS;
export const TIPOS = { ingreso: "issued", gasto: "received" } as const;
export type Tipo = keyof typeof TIPOS;

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Valor de la URL → clave conocida o undefined (cualquier otro texto se ignora). */
export function parseChoice<T extends string>(value: string | undefined, keys: readonly T[]): T | undefined {
  return keys.find((k) => k === value);
}

/**
 * Filtra los movimientos por tipo (ingreso/gasto), estado y texto (cliente, concepto o número, sin tildes ni mayúsculas).
 * «revisar» solo recoge gastos pendientes de revisar: los ingresos nunca lo están.
 */
export function filterInvoices(invoices: readonly InvoiceRow[], opts: { tipo?: Tipo; filtro?: Filtro; q?: string }): InvoiceRow[] {
  const needle = fold((opts.q ?? "").trim());
  return invoices.filter(
    (i) =>
      (!opts.tipo || i.direction === TIPOS[opts.tipo]) &&
      (!opts.filtro || (opts.filtro === "revisar" ? i.direction === "received" && i.deductibility === "pending_review" : i.deductibility === FILTROS[opts.filtro])) &&
      (!needle || fold(`${i.counterparty_name ?? ""} ${i.concept ?? ""} ${i.number ?? ""}`).includes(needle)),
  );
}
