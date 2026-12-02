/**
 * Partidas abiertas del resumen: facturas emitidas por cobrar y gastos por pagar, ya ordenadas para enseñarlas.
 * Solo ordena y recorta lo que el motor (`analyzeReceivables`, `analyzePayables`) ya ha clasificado: no calcula nada fiscal.
 */
export interface OpenItem {
  id: string;
  /** Cliente (cobro) o proveedor (pago); null si la factura no lo indica. */
  name: string | null;
  /** Número de la factura, para reconocerla; null si no tiene. */
  number: string | null;
  issueDate: string;
  dueDate: string | null;
  /** Lo que falta por cobrar o pagar, en céntimos (con IVA y sin retenciones). */
  totalCents: number;
  /** Días de retraso si está vencida; null si no. */
  overdueDays: number | null;
  /** Vence hoy o en los próximos días (solo pagos). */
  dueSoon: boolean;
}

interface OpenSource {
  id: string;
  number: string | null;
  issue_date: string;
  counterparty_name: string | null;
  due_date?: string | null;
  total_cents: number;
}

/**
 * Orden: primero las vencidas (las más atrasadas arriba), después las que vencen antes, luego las que tienen fecha
 * y por último las que no la tienen (por antigüedad de la factura). Con el mismo criterio, por id: orden estable.
 */
export function openItems(rows: readonly OpenSource[], overdueDays: Readonly<Record<string, number>>, dueSoonIds: ReadonlySet<string>, limit: number): OpenItem[] {
  const items: OpenItem[] = rows.map((r) => ({
    id: r.id,
    name: r.counterparty_name?.trim() || null,
    number: r.number?.trim() || null,
    issueDate: r.issue_date,
    dueDate: r.due_date ?? null,
    totalCents: Number(r.total_cents),
    overdueDays: overdueDays[r.id] ?? null,
    dueSoon: dueSoonIds.has(r.id),
  }));
  const rank = (i: OpenItem) => (i.overdueDays !== null ? 0 : i.dueDate ? 1 : 2);
  items.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (b.overdueDays ?? 0) - (a.overdueDays ?? 0) ||
      (a.dueDate ?? a.issueDate).localeCompare(b.dueDate ?? b.issueDate) ||
      a.issueDate.localeCompare(b.issueDate) ||
      a.id.localeCompare(b.id),
  );
  return items.slice(0, Math.max(0, limit));
}
