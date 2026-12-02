"use client";

import { useState } from "react";
import { RichText } from "@/components/content/Sections";
import { SiteLink } from "@/components/layout/SiteLink";
import { CIERRE_ITEMS, CIERRE_PATH, CIERRE_YEAR } from "@/content/cierre-ano";
import { useChecklistProgress } from "@/lib/use-checklist-progress";

const KEY = `afd:cierre-ano-publico:${CIERRE_YEAR}:v1`;
const IDS = CIERRE_ITEMS.map((i) => i.id);

/**
 * Lista de cierre del año, marcable. El avance se guarda solo en el navegador. Se puede imprimir y compartir (enlace a esta
 * página: nunca se comparten las marcas). Sin scripts en línea: es un componente de React empaquetado.
 */
export function CierreAnoChecklist() {
  const { marks, set, reset, ready } = useChecklistProgress(KEY, IDS);
  const [shareNote, setShareNote] = useState("");
  const count = CIERRE_ITEMS.filter((i) => marks[i.id]).length;

  async function share() {
    const url = `${window.location.origin}${CIERRE_PATH}`;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: document.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNote("Enlace copiado.");
    } catch (e) {
      // Cerrar el diálogo de compartir no es un error.
      if (e instanceof DOMException && e.name === "AbortError") return;
      setShareNote(`No hemos podido copiarlo. Copia la dirección: ${url}`);
    }
  }

  return (
    <div className="not-prose" data-ready={ready ? "true" : "false"}>
      <section aria-labelledby="h-cierre" className="scroll-mt-24">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="h-cierre" className="text-2xl font-[750]">
            Tu cierre de {CIERRE_YEAR}
          </h2>
          <p role="status" className="text-sm text-tinta-2" data-testid="progress-cierre">
            {count} de {CIERRE_ITEMS.length} pasos hechos
          </p>
        </div>
        <progress className="mt-3 h-2 w-full max-w-md accent-[var(--color-cuadra)]" max={CIERRE_ITEMS.length} value={count} aria-label="Avance del cierre del año" />
        <ol className="mt-4 space-y-3">
          {CIERRE_ITEMS.map((item, n) => (
            <li key={item.id} className="rounded-lg border border-linea bg-blanco p-4 print-block">
              <div className="flex items-start gap-3">
                <input id={`chk-${item.id}`} type="checkbox" className="mt-1 size-6 shrink-0 accent-[var(--color-cuadra)]" checked={Boolean(marks[item.id])} onChange={(e) => set(item.id, e.target.checked)} aria-describedby={`when-${item.id}`} />
                <div className="min-w-0">
                  <label htmlFor={`chk-${item.id}`} className={`cursor-pointer font-semibold ${marks[item.id] ? "text-tinta-3 line-through" : ""}`}>
                    <span className="text-tinta-3">{n + 1}. </span>
                    {item.title}
                  </label>
                  <p id={`when-${item.id}`} className="mt-1 text-sm text-tinta-2">
                    <strong>Plazo:</strong> {item.when} · <strong>Dónde:</strong> {item.where}
                  </p>
                  <details className="mt-2 text-tinta-2">
                    <summary className="cursor-pointer text-cuadra-oscuro underline underline-offset-2">
                      Qué hacer y fuente<span className="sr-only">: {item.title}</span>
                    </summary>
                    <p className="mt-2">
                      <RichText text={item.detail} />
                    </p>
                    <p className="mt-2 text-sm">
                      Fuente:{" "}
                      <a href={item.source.url} rel="noopener" target="_blank" className="underline underline-offset-2">
                        {item.source.title}
                        <span className="sr-only"> (se abre en una pestaña nueva)</span>
                      </a>
                    </p>
                    {item.link && (
                      <p className="mt-1 text-sm">
                        <SiteLink href={item.link.href} className="underline underline-offset-2">
                          {item.link.label}
                        </SiteLink>
                      </p>
                    )}
                  </details>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="no-print mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-secundario min-h-[44px]" onClick={reset} disabled={count === 0}>
            Empezar de nuevo
          </button>
          <button type="button" className="btn btn-secundario min-h-[44px]" onClick={() => window.print()}>
            Imprimir la lista
          </button>
          <button type="button" className="btn btn-secundario min-h-[44px]" onClick={share}>
            Compartir la lista
          </button>
          <span role="status" className="text-sm text-tinta-2" data-testid="share-note">
            {shareNote}
          </span>
        </div>
      </section>

      <aside className="no-print mt-8 rounded-lg border border-cuadra/30 bg-cuadra-claro p-5" data-testid="cierre-cta" aria-labelledby="h-cierre-cta">
        <h2 id="h-cierre-cta" className="text-xl font-[750]">
          Esta lista, con tus datos
        </h2>
        <p className="mt-2 text-tinta-2">
          Con una cuenta gratuita, la lista se genera con tus facturas: te dice cuántos gastos tienes por revisar, qué borradores quedan, qué te deben y qué debes, qué compras faltan por dar de alta como bienes, si hay saltos en la numeración y cuánto se desviaría tu cuota de autónomos. Cada punto lleva a la pantalla donde se resuelve.
        </p>
        <SiteLink href="/registro/" className="btn btn-primario mt-4">
          Personalizar mi cierre de año
        </SiteLink>
      </aside>
      <p className="no-print mt-6 text-sm text-tinta-3">Tu avance se guarda solo en este navegador. Información general, pendiente de revisión profesional: ante una situación especial, consulta a un asesor.</p>
    </div>
  );
}
