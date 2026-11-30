"use client";

import { useEffect, useState } from "react";
import { RichText } from "@/components/content/Sections";
import { SiteLink } from "@/components/layout/SiteLink";
import { CHECKLISTS, type Checklist } from "@/content/checklist";

const KEY = "afd:checklist-alta-baja:v1";
type Done = Record<string, true>;

function load(): Done {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const valid = new Set(CHECKLISTS.flatMap((c) => c.items.map((i) => i.id)));
    return Object.fromEntries(Object.keys(parsed).filter((k) => valid.has(k)).map((k) => [k, true as const]));
  } catch {
    return {};
  }
}

/**
 * Listas de pasos marcables de alta, cambios y baja. El avance se guarda solo en el navegador (localStorage,
 * con tolerancia a que no esté disponible). Sin scripts en línea: es un componente de React empaquetado.
 */
export function AltaBajaChecklist() {
  const [done, setDone] = useState<Done>({});
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setDone(load());
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(done));
    } catch {
      /* sin persistencia: la lista funciona igual durante la visita */
    }
  }, [done, ready]);

  const toggle = (id: string) =>
    setDone((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = true;
      return next;
    });

  return (
    <div className="not-prose">
      <nav aria-label="Elige el trámite" className="no-print flex flex-wrap gap-2">
        {CHECKLISTS.map((c) => (
          <a key={c.id} href={`#lista-${c.id}`} className="btn btn-secundario min-h-[44px]">
            {c.title}
          </a>
        ))}
      </nav>
      {CHECKLISTS.map((c) => (
        <ChecklistSection key={c.id} list={c} done={done} toggle={toggle} onReset={() => setDone((p) => Object.fromEntries(Object.keys(p).filter((k) => !c.items.some((i) => i.id === k)).map((k) => [k, true as const])))} />
      ))}
      <p className="no-print mt-6 text-sm text-tinta-3">
        Tu avance se guarda solo en este navegador. Información general, pendiente de revisión profesional: ante una situación especial, consulta a un asesor.
      </p>
    </div>
  );
}

function ChecklistSection({ list, done, toggle, onReset }: { list: Checklist; done: Done; toggle: (id: string) => void; onReset: () => void }) {
  const count = list.items.filter((i) => done[i.id]).length;
  return (
    <section id={`lista-${list.id}`} aria-labelledby={`h-${list.id}`} className="mt-10 scroll-mt-24">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id={`h-${list.id}`} className="text-2xl font-[750]">{list.title}</h2>
        <p role="status" className="text-sm text-tinta-2" data-testid={`progress-${list.id}`}>
          {count} de {list.items.length} pasos hechos
        </p>
      </div>
      <p className="mt-2 max-w-3xl text-tinta-2">{list.intro}</p>
      <progress className="mt-3 h-2 w-full max-w-md accent-[var(--color-cuadra)]" max={list.items.length} value={count} aria-label={`Avance de ${list.title}`} />
      <ol className="mt-4 space-y-3">
        {list.items.map((item, n) => (
          <li key={item.id} className="rounded-lg border border-linea bg-blanco p-4 print-block">
            <div className="flex items-start gap-3">
              <input
                id={`chk-${item.id}`}
                type="checkbox"
                className="mt-1 size-6 shrink-0 accent-[var(--color-cuadra)]"
                checked={Boolean(done[item.id])}
                onChange={() => toggle(item.id)}
                aria-describedby={`when-${item.id}`}
              />
              <div className="min-w-0">
                <label htmlFor={`chk-${item.id}`} className={`cursor-pointer font-semibold ${done[item.id] ? "text-tinta-3 line-through" : ""}`}>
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
                  <p className="mt-2"><RichText text={item.detail} /></p>
                  <p className="mt-2 text-sm">
                    Fuente:{" "}
                    <a href={item.source.url} rel="noopener" target="_blank" className="underline underline-offset-2">
                      {item.source.title}
                      <span className="sr-only"> (se abre en una pestaña nueva)</span>
                    </a>
                  </p>
                  {item.link && (
                    <p className="mt-1 text-sm">
                      <SiteLink href={item.link.href} className="underline underline-offset-2">{item.link.label}</SiteLink>
                    </p>
                  )}
                </details>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <div className="no-print mt-4 flex flex-wrap gap-3">
        <button type="button" className="btn btn-secundario min-h-[44px]" onClick={onReset} disabled={count === 0}>
          Empezar de nuevo esta lista
        </button>
        <button type="button" className="btn btn-secundario min-h-[44px]" onClick={() => window.print()}>
          Imprimir la lista
        </button>
      </div>
    </section>
  );
}
