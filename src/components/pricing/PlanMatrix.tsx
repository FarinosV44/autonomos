import { Fragment } from "react";
import { MATRIX_GROUPS, type ResolvedCell, type ResolvedRow } from "@/content/plan-matrix";
import type { Plan, PlanId } from "@/content/pricing";

/**
 * Matriz de funciones por plan. Los tics (✓) solo salen de `buildMatrix`: una función que no existe todavía NUNCA lleva tic,
 * sale «Próximamente» con su propio estilo (ámbar y reloj, no solo color). Un guion es «no incluido».
 *
 *  - Escritorio (md+): tabla real con cabecera fija al desplazar y primera columna como cabecera de fila.
 *  - Móvil: una ficha por función con los cuatro planes en lista de definiciones; sin scroll horizontal.
 * Se pintan las dos versiones y CSS oculta una (display:none la quita también del árbol de accesibilidad, así que un
 * lector de pantalla solo ve una).
 */
function Symbol({ cell }: { cell: ResolvedCell }) {
  if (cell.state === "yes")
    return (
      <span className="inline-flex items-center justify-center" data-state="yes">
        <svg aria-hidden viewBox="0 0 20 20" className="size-5 text-cuadra" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 10.5l4 4 8-9" />
        </svg>
        <span className="sr-only">Incluido</span>
      </span>
    );
  if (cell.state === "no")
    return (
      <span data-state="no" className="inline-flex items-center justify-center text-tinta-3">
        <span aria-hidden>—</span>
        <span className="sr-only">No incluido</span>
      </span>
    );
  if (cell.state === "limit")
    return (
      <span data-state="limit" className="cifra font-semibold text-tinta">
        {cell.text}
      </span>
    );
  return (
    <span data-state={cell.state} className="etiqueta-estado etiqueta-proximamente max-w-full text-center">
      {cell.text}
    </span>
  );
}

export function PlanMatrix({ rows, plans }: { rows: ResolvedRow[]; plans: Plan[] }) {
  return (
    <div data-testid="plan-matrix">
      <p className="mb-3 text-sm text-tinta-2">
        <span className="font-semibold text-tinta">✓</span> incluido · <span className="font-semibold text-tinta">—</span> no incluido · una cifra es el límite del plan ·{" "}
        <span className="etiqueta-estado etiqueta-proximamente">Próximamente</span> aún no se puede usar y no se cuenta como incluido.
      </p>

      {/* Escritorio */}
      <div className="hidden md:block">
        <table className="w-full border-separate border-spacing-0 text-left text-[0.95rem]">
          <caption className="sr-only">Funciones incluidas en cada plan</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky top-16 z-20 border-b-2 border-tinta bg-papel px-3 py-3 text-sm font-semibold text-tinta-2">
                Función
              </th>
              {plans.map((p) => (
                <th key={p.id} scope="col" className="sticky top-16 z-20 border-b-2 border-tinta bg-papel px-3 py-3 text-center">
                  <span className="block text-base font-bold text-tinta">{p.name}</span>
                  <span className="cifra block text-sm font-medium text-tinta-2">{p.monthly === 0 ? "0 €" : `${p.fromPrice ? "desde " : ""}${new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2 }).format(p.monthly)} €/mes`}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MATRIX_GROUPS.map((g) => {
              const groupRows = rows.filter((r) => r.group === g.id);
              if (groupRows.length === 0) return null;
              return (
                <Fragment key={g.id}>
                  <tr>
                    <th scope="colgroup" colSpan={plans.length + 1} className="bg-linea-suave px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-tinta-2">
                      {g.label}
                    </th>
                  </tr>
                  {groupRows.map((r) => (
                    <tr key={r.id} data-row={r.id} className="hover:bg-blanco/70">
                      <th scope="row" className="border-b border-linea px-3 py-3 align-top font-medium text-tinta">
                        {r.label}
                        {r.hint && <span className="mt-0.5 block text-sm font-normal text-tinta-2">{r.hint}</span>}
                      </th>
                      {plans.map((p) => (
                        <td key={p.id} className="border-b border-linea px-3 py-3 text-center align-middle">
                          <Symbol cell={r.cells[p.id as PlanId]} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Móvil */}
      <div className="md:hidden">
        {MATRIX_GROUPS.map((g) => {
          const groupRows = rows.filter((r) => r.group === g.id);
          if (groupRows.length === 0) return null;
          return (
            <section key={g.id} aria-label={g.label} className="mb-6">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-tinta-2">{g.label}</h3>
              <ul className="space-y-3">
                {groupRows.map((r) => (
                  <li key={r.id} data-row-mobile={r.id} className="rounded-md border border-linea bg-blanco p-4">
                    <p className="font-semibold text-tinta">{r.label}</p>
                    {r.hint && <p className="text-sm text-tinta-2">{r.hint}</p>}
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                      {plans.map((p) => (
                        <div key={p.id} className="flex min-w-0 items-center justify-between gap-2 border-t border-linea-suave pt-2">
                          <dt className="text-sm text-tinta-2">{p.name}</dt>
                          <dd className="min-w-0 text-right">
                            <Symbol cell={r.cells[p.id as PlanId]} />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
