import type { InvoiceRow } from "@/server/account";

/**
 * Filtro por estado de /app/facturas: `?filtro=revisar` es el enlace que usan el resumen y los avisos;
 * `pendientes` son las facturas emitidas pendientes de cobro, `por-pagar` los gastos pendientes de pago y `anuladas` las que se anularon (por defecto no se listan).
 */
export const FILTROS = { revisar: "pending_review", deducible: "deductible", "no-deducible": "not_deductible", pendientes: "pending", "por-pagar": "pending", anuladas: "void" } as const;
export type Filtro = keyof typeof FILTROS;
export const TIPOS = { ingreso: "issued", gasto: "received" } as const;
export type Tipo = keyof typeof TIPOS;

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Valor de la URL → clave conocida o undefined (cualquier otro texto se ignora). */
export function parseChoice<T extends string>(value: string | undefined, keys: readonly T[]): T | undefined {
  return keys.find((k) => k === value);
}

function matchesFiltro(i: InvoiceRow, filtro: Filtro): boolean {
  switch (filtro) {
    case "revisar":
      return i.direction === "received" && i.deductibility === "pending_review";
    case "pendientes":
      return i.direction === "issued" && i.payment_status === "pending";
    case "por-pagar":
      return i.direction === "received" && i.payment_status === "pending";
    case "anuladas":
      return i.status === "void";
    default:
      return i.deductibility === FILTROS[filtro];
  }
}

/**
 * Filtra los movimientos por tipo (ingreso/gasto), estado y texto (cliente, concepto, serie o número, sin tildes ni mayúsculas).
 * «revisar» solo recoge gastos pendientes de revisar: los ingresos nunca lo están. Las facturas anuladas solo salen con «anuladas».
 */
export function filterInvoices(invoices: readonly InvoiceRow[], opts: { tipo?: Tipo; filtro?: Filtro; q?: string }): InvoiceRow[] {
  const needle = fold((opts.q ?? "").trim());
  return invoices.filter(
    (i) =>
      (opts.filtro === "anuladas" ? i.status === "void" : i.status !== "void") &&
      (!opts.tipo || i.direction === TIPOS[opts.tipo]) &&
      (!opts.filtro || matchesFiltro(i, opts.filtro)) &&
      (!needle || fold(`${i.counterparty_name ?? ""} ${i.concept ?? ""} ${i.series ?? ""} ${i.number ?? ""}`).includes(needle)),
  );
}
