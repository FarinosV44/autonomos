import type { ReactNode } from "react";
import { EmptyState } from "./EmptyState";
import { SkeletonBlock } from "./Skeleton";

export interface Column<T> {
  key: string;
  header: string;
  /** Importes y cifras: alineadas a la derecha, cifras tabulares, sin partir. */
  align?: "right";
  cell: (row: T) => ReactNode;
  /** Primera columna de la tarjeta móvil (título). Si ninguna lo marca, la primera hace de título. */
  primary?: boolean;
  /** Oculta esta columna en la tarjeta móvil (p. ej. datos secundarios). */
  hideOnCard?: boolean;
  /** Clases extra de la celda (anchos máximos, etc.). */
  className?: string;
  /** Cabecera de fila (th scope="row"): lo que identifica el renglón. */
  rowHeader?: boolean;
}

/**
 * Tabla densa con cabecera fija, región desplazable y enfocable (teclado), y tarjetas apiladas en móvil: ninguna
 * columna obliga a desplazarse de lado en un teléfono. Estados vacío y de carga incluidos.
 * Server component: las funciones `cell` se ejecutan en el servidor.
 */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  empty,
  loading = false,
  footer,
  maxHeight = "max-h-[min(72vh,46rem)]",
  minWidth = "min-w-[40rem]",
  cardsBelow = "md",
  rowClassName,
}: {
  caption: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
  loading?: boolean;
  /** Fila de totales (se pinta como `<tfoot>`; en móvil, bajo las tarjetas). */
  footer?: { label: string; cells: Record<string, ReactNode> };
  maxHeight?: string;
  minWidth?: string;
  /** Punto de corte desde el que se ve la tabla (por debajo, tarjetas). */
  cardsBelow?: "md" | "lg";
  /** Clases extra por fila (resaltar el periodo elegido, una fila de totales…). */
  rowClassName?: (row: T) => string;
}) {
  const tableShow = cardsBelow === "lg" ? "hidden lg:block" : "hidden md:block";
  const cardsShow = cardsBelow === "lg" ? "lg:hidden" : "md:hidden";
  if (loading) {
    return (
      <div aria-busy="true" className="space-y-2 rounded-2xl border border-linea bg-blanco p-4">
        {Array.from({ length: 5 }, (_, i) => (
          <SkeletonBlock key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }
  if (rows.length === 0) {
    return <div className="rounded-2xl border border-linea bg-blanco">{empty ?? <EmptyState title="Sin resultados" />}</div>;
  }
  const title = columns.find((c) => c.primary) ?? columns[0];
  const rest = columns.filter((c) => c !== title && !c.hideOnCard);
  return (
    <div>
      <div role="region" aria-label={`${caption} (se puede desplazar)`} tabIndex={0} className={`${tableShow} ${maxHeight} overflow-auto rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)]`}>
        <table className={`w-full border-separate border-spacing-0 text-left text-[0.95rem] ${minWidth}`}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={`sticky top-0 z-10 border-b border-linea bg-papel px-4 py-3 text-xs font-semibold uppercase tracking-wide text-tinta-2 ${c.align === "right" ? "text-right" : ""}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={rowKey(r)} className={`group hover:bg-cuadra-claro/30 ${rowClassName?.(r) ?? ""}`}>
                {columns.map((c) => {
                  const cls = `border-b border-linea-suave px-4 py-3 align-top group-last:border-b-0 ${c.align === "right" ? "cifra-tab whitespace-nowrap text-right" : "romper"} ${c.className ?? ""}`;
                  return c.rowHeader ? (
                    <th key={c.key} scope="row" className={`${cls} font-normal`}>
                      {c.cell(r)}
                    </th>
                  ) : (
                    <td key={c.key} className={cls}>
                      {c.cell(r)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {footer && (
            <tfoot>
              <tr className="font-semibold">
                {columns.map((c, i) =>
                  i === 0 ? (
                    <th key={c.key} scope="row" className="sticky bottom-0 border-t border-linea bg-papel px-4 py-3 text-left">
                      {footer.label}
                    </th>
                  ) : (
                    <td key={c.key} className={`sticky bottom-0 border-t border-linea bg-papel px-4 py-3 ${c.align === "right" ? "cifra-tab whitespace-nowrap text-right" : ""}`}>
                      {footer.cells[c.key] ?? null}
                    </td>
                  ),
                )}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <ul className={`${cardsShow} space-y-3`} aria-label={caption}>
        {rows.map((r) => (
          <li key={rowKey(r)} className={`rounded-2xl border border-linea bg-blanco p-4 shadow-[0_1px_2px_rgba(20,35,31,0.05)] ${rowClassName?.(r) ?? ""}`}>
            <div className="romper font-semibold">{title.cell(r)}</div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[0.95rem]">
              {rest.map((c) => (
                <div key={c.key} className={`min-w-0 ${c.align === "right" ? "" : "col-span-2"} ${c.align === "right" ? "text-left" : ""}`}>
                  <dt className="text-xs font-medium uppercase tracking-wide text-tinta-3">{c.header}</dt>
                  <dd className={`romper ${c.align === "right" ? "cifra-tab" : ""}`}>{c.cell(r)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
        {footer && (
          <li className="rounded-2xl border border-linea bg-papel p-4 font-semibold">
            <p>{footer.label}</p>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
              {columns.filter((c, i) => i > 0 && footer.cells[c.key] != null).map((c) => (
                <div key={c.key}>
                  <dt className="text-xs font-medium uppercase tracking-wide text-tinta-3">{c.header}</dt>
                  <dd className="cifra-tab">{footer.cells[c.key]}</dd>
                </div>
              ))}
            </dl>
          </li>
        )}
      </ul>
    </div>
  );
}
