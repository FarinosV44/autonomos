"use client";

import { type CalculationResult, type Decisions2027Result, type DecisionItem, calculateDecisions2027, explainResult } from "@cuadra/tax-engine";
import { useEffect, useMemo, useState } from "react";
import { SiteLink } from "@/components/layout/SiteLink";
import { DECISION_FIELDS, DECISION_FIELD_GATES, defaultDecisionValues, toDecisionsInput } from "@/content/decisiones-2027";
import { formatDate, formatEur, formatPct } from "@/lib/format";
import { madridIso } from "@/lib/madrid-date";
import { ResultDetails } from "./ResultDetails";
import { Field } from "./Calculator";

type Values = Record<string, unknown>;

const BADGE: Record<DecisionItem["applicable"], { text: string; cls: string }> = {
  si: { text: "Aplicable", cls: "border-cuadra bg-cuadra-claro text-cuadra-oscuro" },
  condicionado: { text: "Aplicable con condiciones", cls: "border-hacienda bg-hacienda-claro text-hacienda-fuerte" },
  no: { text: "No aplicable", cls: "border-linea bg-linea-suave text-tinta-2" },
  pendiente: { text: "Faltan datos", cls: "border-hacienda bg-hacienda-claro text-hacienda-fuerte" },
};

function visible(name: string, values: Values): boolean {
  const gate = DECISION_FIELD_GATES[name];
  if (!gate) return true;
  return gate.startsWith("!") ? !values[gate.slice(1)] : Boolean(values[gate]);
}

/**
 * Asistente de decisiones 2027. Calcula con el motor fiscal en el navegador (los datos no salen del dispositivo).
 * La versión privada (`initial`) llega con el formulario relleno desde el libro de facturas.
 */
export function Decisiones2027({ initial, explanations, cta = { href: "/contacto/", label: "Hablar con un asesor" } }: { initial?: Values; explanations?: boolean; cta?: { href: string; label: string } }) {
  const defaults = useMemo(() => ({ ...defaultDecisionValues(), ...initial }), [initial]);
  const [values, setValues] = useState<Values>(defaults);
  const [today, setToday] = useState<string | undefined>(undefined);
  // La fecha de hoy se fija tras montar: así el HTML del servidor y el del navegador coinciden.
  useEffect(() => setToday(madridIso()), []);

  const { result, error } = useMemo(() => {
    try {
      return { result: calculateDecisions2027(toDecisionsInput(values, today) as never), error: null as string | null };
    } catch {
      return { result: null, error: "Revisa los datos: algún importe o porcentaje no tiene un valor válido." };
    }
  }, [values, today]);

  const set = (name: string, v: unknown) => setValues((prev) => ({ ...prev, [name]: v }));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
      <form className="formulario-tarjeta space-y-5 self-start p-5 sm:p-6" onSubmit={(e) => e.preventDefault()} aria-label="Tus datos de 2026">
        {DECISION_FIELDS.filter((f) => visible(f.name, values)).map((f) => (
          <Field key={f.name} field={f} value={values[f.name]} onChange={(v) => set(f.name, v)} />
        ))}
        <button type="button" className="text-sm text-tinta-3 underline underline-offset-4 hover:text-tinta" onClick={() => setValues(defaults)}>
          Restablecer valores
        </button>
      </form>

      <section id="resultado" aria-live="polite" aria-label="Resultado" className="scroll-mt-20 space-y-5">
        {error && (
          <div role="alert" data-testid="calc-error" className="rounded-md border border-aviso bg-aviso-claro p-4 text-aviso">
            {error}
          </div>
        )}
        {result && (
          <>
            <div role="note" data-testid="rdl-status" className="rounded-lg border border-hacienda bg-hacienda-claro p-4 text-sm text-tinta">
              <p className="font-semibold text-hacienda-fuerte">Real Decreto-ley 43/2026 pendiente de convalidación</p>
              <p className="mt-1">
                El Congreso debe convalidarlo; si no lo hace, las reglas de 2027 decaen. A 1 de diciembre de 2026 no hemos podido confirmar la votación. Toma estas recomendaciones como previsión.
              </p>
            </div>
            {result.result.decisions.map((d) => (
              <DecisionCard key={d.id} item={d} />
            ))}
            <div className="rounded-lg border border-linea bg-blanco">
              <ResultDetails result={result as CalculationResult<Decisions2027Result>} explanations={explanations ? explainResult(result) : undefined} />
            </div>
            <PendingList items={result.result.pendingConfirmation} />
            <div className="rounded-lg border border-cuadra/30 bg-cuadra-claro p-5" data-testid="advisor-cta">
              <p className="text-lg font-semibold">¿Quieres decidirlo con un asesor?</p>
              <p className="mt-2 text-tinta-2">Revisamos tu caso con tus datos reales antes de que venza cada plazo y te decimos qué presentar y cuándo.</p>
              <SiteLink href={cta.href} className="btn btn-primario mt-4">
                {cta.label}
              </SiteLink>
            </div>
          </>
        )}
      </section>
    </div>
  );
}


function figureText(f: DecisionItem["figures"][number]): string {
  return f.unit === "%" ? formatPct(f.value) : formatEur(f.value);
}

function DecisionCard({ item }: { item: DecisionItem }) {
  const badge = BADGE[item.applicable];
  const headingId = `dec-${item.id}`;
  return (
    <article className="rounded-lg border border-linea bg-blanco" aria-labelledby={headingId} data-testid={`decision-${item.id}`}>
      <div className="border-b border-linea-suave p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id={headingId} className="text-xl font-semibold">
            {item.title}
          </h2>
          <span className={`rounded-full border px-3 py-1 text-sm font-medium ${badge.cls}`}>{badge.text}</span>
        </div>
        <p className="mt-3 text-lg font-medium text-tinta" data-testid={`headline-${item.id}`}>
          {item.headline}
        </p>
      </div>

      {item.figures.length > 0 && (
        <dl className="grid grid-cols-1 sm:grid-cols-2">
          {item.figures.map((f) => (
            <div key={f.label} className="border-b border-linea-suave p-4 sm:px-6 sm:odd:border-r">
              <dt className="text-sm text-tinta-2">{f.label}</dt>
              <dd className="cifra mt-0.5 text-xl font-semibold text-tinta">{figureText(f)}</dd>
            </div>
          ))}
        </dl>
      )}

      {item.reasons.length > 0 && (
        <div className="border-b border-linea-suave p-4 sm:px-6">
          <h3 className="font-semibold">Por qué</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-tinta-2">
            {item.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {item.deadlines.length > 0 && (
        <div className="border-b border-linea-suave p-4 sm:px-6">
          <h3 className="font-semibold">Plazos</h3>
          <table className="mt-2 w-full border-collapse text-[0.95rem]">
            <caption className="sr-only">Plazos de {item.title}</caption>
            <thead>
              <tr className="text-left text-sm text-tinta-3">
                <th scope="col" className="py-1 pr-3 font-medium">
                  Qué
                </th>
                <th scope="col" className="py-1 pr-3 font-medium">
                  Hasta
                </th>
                <th scope="col" className="py-1 font-medium">
                  Te quedan
                </th>
              </tr>
            </thead>
            <tbody>
              {item.deadlines.map((d) => (
                <tr key={d.label} className="border-t border-linea-suave align-top">
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    {d.label}
                    {d.basis === "pendiente" && <span className="block text-sm text-hacienda-fuerte">Pendiente de confirmar</span>}
                    {d.basis === "calendario" && <span className="block text-sm text-tinta-3">Plazo ordinario del calendario fiscal</span>}
                  </th>
                  <td className="cifra whitespace-nowrap py-2 pr-3">{formatDate(d.to)}</td>
                  <td className="py-2">{d.expired ? "Vencido" : d.daysLeft === null ? "—" : d.daysLeft === 0 ? "Hoy es el último día" : `${d.daysLeft} ${d.daysLeft === 1 ? "día" : "días"}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <details className="p-4 sm:px-6">
        <summary className="cursor-pointer font-medium text-cuadra-oscuro underline underline-offset-2">Fuentes y lo que falta por confirmar</summary>
        <ul className="mt-2 space-y-1 text-sm">
          {item.sources.map((s) => (
            <li key={`${s.id}-${s.reference ?? ""}`}>
              <a className="underline underline-offset-2 hover:text-cuadra" href={s.url} target="_blank" rel="noopener noreferrer">
                {s.title}
                <span className="sr-only"> (se abre en una pestaña nueva)</span>
              </a>
              {s.reference && <span className="block text-tinta-3">{s.reference}</span>}
            </li>
          ))}
        </ul>
        {item.pending.length > 0 && (
          <>
            <p className="mt-3 text-sm font-medium">Pendiente de confirmar</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-tinta-2">
              {item.pending.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </>
        )}
      </details>
    </article>
  );
}

function PendingList({ items }: { items: string[] }) {
  return (
    <section aria-labelledby="pendiente-confirmar" className="rounded-lg border border-linea bg-blanco p-5">
      <h2 id="pendiente-confirmar" className="text-lg font-semibold">
        Lo que no hemos podido confirmar
      </h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-tinta-2">
        {items.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </section>
  );
}
