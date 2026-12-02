"use client";

import { AppLink } from "@/components/app/ui/AppLink";
import { AppIcon } from "@/components/app/ui/icons";
import { Card } from "@/components/app/ui/Card";
import { Pill, type PillTone } from "@/components/app/ui/Pill";
import { useChecklistProgress } from "@/lib/use-checklist-progress";

export interface YearCloseView {
  id: string;
  status: "ok" | "todo" | "info";
  title: string;
  text: string;
  details?: string[];
  action?: { href: string; label: string };
  second?: { href: string; label: string };
}

const STATUS: Record<YearCloseView["status"], { tone: PillTone; label: string }> = { ok: { tone: "ok", label: "Nada pendiente" }, todo: { tone: "warn", label: "Por hacer" }, info: { tone: "info", label: "Para saber" } };

/**
 * Lista de cierre de año marcable con los datos de la cuenta. El estado de cada punto (hecho, por hacer, para saber) lo
 * decide el servidor con los datos; la marca es del usuario y se guarda solo en el navegador. Un punto sin nada pendiente
 * llega marcado; si el usuario lo desmarca, se respeta su decisión.
 */
export function YearCloseChecklist({ items, year, scope }: { items: readonly YearCloseView[]; year: number; scope: string }) {
  const { marks, set, reset, ready } = useChecklistProgress(
    `afd:cierre-ano-cuenta:${scope}:${year}:v1`,
    items.map((i) => i.id),
  );
  const checked = (i: YearCloseView) => marks[i.id] ?? i.status === "ok";
  const done = items.filter(checked).length;
  return (
    <Card title={`Tu cierre de ${year}`} description="Cada punto sale de tus facturas y de tu perfil. Márcalos según los resuelvas: tu avance se guarda solo en este navegador." testId="year-close" id="cierre">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm font-medium text-tinta-2" data-testid="year-close-progress" data-ready={ready ? "true" : "false"}>
          {done} de {items.length} puntos hechos
        </p>
        <button type="button" className="btn btn-secundario min-h-[44px]" onClick={reset} disabled={Object.keys(marks).length === 0}>
          Borrar mis marcas
        </button>
      </div>
      <progress className="mt-3 h-2 w-full max-w-md accent-[var(--color-cuadra)]" max={items.length} value={done} aria-label={`Avance del cierre de ${year}`} />
      <ul className="mt-4 divide-y divide-linea-suave">
        {items.map((it) => {
          const st = STATUS[it.status];
          const isDone = checked(it);
          return (
            <li key={it.id} className="py-4 first:pt-0 last:pb-0" data-testid={`year-close-${it.id}`}>
              <div className="flex items-start gap-3">
                <input id={`yc-${it.id}`} type="checkbox" className="mt-1 size-6 shrink-0 accent-[var(--color-cuadra)]" checked={isDone} onChange={(e) => set(it.id, e.target.checked)} aria-describedby={`yc-${it.id}-text`} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`yc-${it.id}`} className={`cursor-pointer font-semibold ${isDone ? "text-tinta-3 line-through" : ""}`}>
                      {it.title}
                    </label>
                    <Pill tone={st.tone}>{st.label}</Pill>
                  </div>
                  <p id={`yc-${it.id}-text`} className="mt-0.5 max-w-3xl text-tinta-2">
                    {it.text}
                  </p>
                  {it.details && it.details.length > 0 && (
                    <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-tinta-2">
                      {it.details.map((d, k) => (
                        <li key={`${k}-${d}`} className="romper">
                          {d}
                        </li>
                      ))}
                    </ul>
                  )}
                  {(it.action || it.second) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {it.action && (
                        <AppLink href={it.action.href} className={`btn ${it.status === "todo" ? "btn-primario" : "btn-secundario"}`}>
                          {it.action.label}
                          <AppIcon name="arrowRight" className="size-4" />
                        </AppLink>
                      )}
                      {it.second && (
                        <AppLink href={it.second.href} className="btn btn-secundario">
                          {it.second.label}
                        </AppLink>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
