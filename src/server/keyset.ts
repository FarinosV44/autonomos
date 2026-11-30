/**
 * Paginación por clave (issue_date, id) para recorrer `invoices` sin OFFSET: estable aunque se
 * inserten o borren filas mientras se lee (con OFFSET se podrían saltar o repetir facturas).
 */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Filtro `.or()` de PostgREST con las filas posteriores a `last` en el orden (issue_date dir, id asc).
 * Se interpola en un filtro, así que solo acepta valores con la forma exacta de una fecha y un uuid.
 */
export function keysetAfter(last: { issue_date: string; id: string }, dateDirection: "asc" | "desc"): string {
  if (!ISO_DATE.test(last.issue_date) || !UUID.test(last.id)) throw new Error("Clave de paginación no válida");
  const cmp = dateDirection === "asc" ? "gt" : "lt";
  return `issue_date.${cmp}.${last.issue_date},and(issue_date.eq.${last.issue_date},id.gt.${last.id})`;
}
