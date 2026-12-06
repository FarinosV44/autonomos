"use client";

import { getCalculator, type CalculationResult } from "@cuadra/tax-engine";
import { useEffect, useId, useMemo, useState } from "react";
import type { FieldDef, Highlight, ToolDef } from "@/content/tools";
import { parseEsNumber } from "@/lib/es-number";
import { formatEur, formatValue, getPath } from "@/lib/format";
import { ResultDetails } from "./ResultDetails";
import { SaveSimulation } from "./SaveSimulation";

type Values = Record<string, unknown>;

const TONE_CLASS: Record<Highlight["tone"], string> = {
  tuyo: "text-cuadra",
  hacienda: "text-hacienda-fuerte",
  ss: "text-ss",
  neutral: "text-tinta",
};

/**
 * Calculadora interactiva. Ejecuta el MISMO motor fiscal que la API y el servidor MCP,
 * directamente en el navegador: los datos introducidos no salen del dispositivo.
 */
export function Calculator({ tool }: { tool: Pick<ToolDef, "slug" | "calculatorId" | "fields" | "highlights"> }) {
  const storageKey = `cuadra:tool:${tool.slug}`;
  const initial = useMemo(() => Object.fromEntries(tool.fields.map((f) => [f.name, f.default])), [tool.fields]);
  const [values, setValues] = useState<Values>(initial);
  const [restored, setRestored] = useState(false);

  // Recupera la última simulación guardada en este dispositivo.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) setValues({ ...initial, ...JSON.parse(saved) });
    } catch {
      /* almacenamiento no disponible: se usan los valores por defecto */
    }
    setRestored(true);
  }, [initial, storageKey]);

  useEffect(() => {
    if (!restored) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(values));
    } catch {
      /* sin persistencia */
    }
  }, [values, restored, storageKey]);

  const { result, error } = useMemo(() => {
    const calc = getCalculator(tool.calculatorId);
    if (!calc) return { result: null, error: "Calculadora no disponible." };
    try {
      return { result: calc.run(values) as CalculationResult<Record<string, unknown>>, error: null };
    } catch (e) {
      return { result: null, error: humanError(e, tool.fields) };
    }
  }, [tool.calculatorId, values]);

  const set = (name: string, v: unknown) => setValues((prev) => ({ ...prev, [name]: v }));
  const primary = tool.highlights.find((h) => h.primary) ?? tool.highlights[0];
  const secondary = tool.highlights.filter((h) => h !== primary);
  // Las listas (motivos) van en bloques propios: así la cuadrícula de cifras conserva su alternancia de divisores.
  const lists = secondary.filter((h) => h.format === "list");
  const stats = secondary.filter((h) => h.format !== "list");

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-10">
      <form className="formulario-tarjeta space-y-5 self-start p-5 sm:p-6" onSubmit={(e) => e.preventDefault()} aria-label="Datos de la simulación">
        {tool.fields.map((f) => (
          <Field key={f.name} field={f} value={values[f.name]} onChange={(v) => set(f.name, v)} />
        ))}
        <button type="button" className="text-sm text-tinta-3 underline underline-offset-4 hover:text-tinta" onClick={() => setValues(initial)}>
          Restablecer valores de ejemplo
        </button>
      </form>

      <section id="resultado" aria-live="polite" aria-label="Resultado" className="scroll-mt-20 lg:sticky lg:top-24 lg:self-start">
        {error && (
          <div role="alert" data-testid="calc-error" className="rounded-md border border-aviso bg-aviso-claro p-4 text-aviso">
            {error}
          </div>
        )}
        {result && (
          <div className="rounded-lg border border-linea bg-blanco">
            <div className="border-b border-linea-suave p-5 sm:p-6">
              <p className="text-sm text-tinta-2">{primary.label}</p>
              <p className={`cifra mt-1 text-4xl font-[750] tracking-[-0.03em] sm:text-5xl ${TONE_CLASS[primary.tone]}`}>
                {formatValue(getPath(result.result, primary.path), primary.format)}
              </p>
              <p className="mt-2 text-sm text-tinta-3">
                Estimación con normativa {result.fiscalYear} · actualizada el {result.normativeUpdatedAt.split("-").reverse().join("/")}
              </p>
            </div>
            {lists.map((h) => (
              <dl key={h.path} className="border-b border-linea-suave p-4 sm:px-6">
                <dt className="text-sm text-tinta-2">{h.label}</dt>
                <dd className="mt-1">
                  <ul className="list-disc space-y-1 pl-5 text-base text-tinta">
                    {([] as unknown[]).concat(getPath(result.result, h.path) ?? []).map((item) => (
                      <li key={String(item)}>{String(item)}</li>
                    ))}
                  </ul>
                </dd>
              </dl>
            ))}
            <dl className="grid grid-cols-1 sm:grid-cols-2">
              {stats.map((h) => (
                <div key={h.path} className="border-b border-linea-suave p-4 sm:px-6 sm:odd:border-r">
                  <dt className="text-sm text-tinta-2">{h.label}</dt>
                  <dd className={`cifra mt-0.5 text-xl font-semibold ${h.format === "text" ? "text-base font-normal" : ""} ${TONE_CLASS[h.tone]}`}>
                    {formatValue(getPath(result.result, h.path), h.format)}
                  </dd>
                </div>
              ))}
            </dl>
            <ResultDetails result={result} />
            <SaveSimulation slug={tool.slug} values={values} />
          </div>
        )}
      </section>

      {result && (
        // Móvil: el resultado principal siempre visible mientras se rellenan los datos, por encima de la barra de contacto (oculta desde md).
        <a href="#resultado" className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 md:bottom-3 flex items-center justify-between gap-3 rounded-lg border border-linea bg-blanco/95 px-4 py-3 shadow-[0_8px_24px_-12px_rgba(20,35,31,0.35)] backdrop-blur lg:hidden">
          <span className="text-sm text-tinta-2">{primary.label}</span>
          <span className={`cifra text-xl font-[750] ${TONE_CLASS[primary.tone]}`}>{formatValue(getPath(result.result, primary.path), primary.format)}</span>
        </a>
      )}
    </div>
  );
}

function humanError(e: unknown, fields: FieldDef[]): string {
  if (e && typeof e === "object" && "issues" in e) {
    const issues = (e as { issues: Array<{ path: PropertyKey[]; message: string }> }).issues;
    // Nombres que entiende la persona (la etiqueta del campo), nunca el nombre interno.
    const labels = [...new Set(issues.map((i) => fields.find((f) => f.name === String(i.path[0]))?.label ?? "algún dato"))];
    const list = labels.map((l) => `«${l}»`).join(", ");
    return labels.length === 1 ? `Revisa los datos: ${list} no tiene un valor válido.` : `Revisa los datos: ${list} no tienen un valor válido.`;
  }
  return "No se ha podido calcular con estos datos. Revisa los importes.";
}

export function Field({ field, value, onChange }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const id = useId();
  const helpId = `${id}-help`;
  const help = field.help ? (
    <p id={helpId} className="campo-ayuda">
      {field.help}
    </p>
  ) : null;
  const describedBy = field.help ? helpId : undefined;

  switch (field.type) {
    case "boolean":
      return (
        <div>
          <label htmlFor={id} className="flex min-h-[44px] cursor-pointer items-start gap-3">
            <input id={id} type="checkbox" className="mt-1 size-5 accent-[var(--color-cuadra)]" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} aria-describedby={describedBy} />
            <span>{field.label}</span>
          </label>
          {help}
        </div>
      );
    case "select":
      return (
        <div>
          <label htmlFor={id} className="campo-etiqueta">
            {field.label}
          </label>
          <select
            id={id}
            className="campo"
            value={String(value)}
            aria-describedby={describedBy}
            onChange={(e) => {
              const opt = field.options.find((o) => String(o.value) === e.target.value);
              onChange(opt ? opt.value : e.target.value);
            }}
          >
            {field.options.map((o) => (
              <option key={String(o.value)} value={String(o.value)}>
                {o.label}
              </option>
            ))}
          </select>
          {help}
        </div>
      );
    case "ages":
      return <AgesField id={id} field={field} value={(value as number[]) ?? []} onChange={onChange} help={help} describedBy={describedBy} />;
    case "vatLines":
      return <VatLinesField field={field} value={(value as Array<{ base: number; rate: number }>) ?? []} onChange={onChange} help={help} />;
    default:
      return (
        <div>
          <label htmlFor={id} className="campo-etiqueta">
            {field.label}
          </label>
          <div className="relative">
            <NumberInput id={id} className="campo cifra pr-12 font-medium" value={value as number} onChange={onChange} describedBy={describedBy} />
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center font-medium text-tinta-2">
              {field.type === "money" ? "€" : (field.suffix ?? "")}
            </span>
          </div>
          {help}
        </div>
      );
  }
}

/** Campo numérico que conserva lo que escribe el usuario (comas, puntos de miles) y emite el número. */
function NumberInput({ id, className, value, onChange, describedBy }: { id: string; className: string; value: number; onChange: (v: number) => void; describedBy?: string }) {
  const [text, setText] = useState(numberToInput(value));
  useEffect(() => {
    setText((t) => (parseInput(t) === value ? t : numberToInput(value)));
  }, [value]);
  return (
    <input
      id={id}
      className={className}
      inputMode="decimal"
      autoComplete="off"
      value={text}
      aria-describedby={describedBy}
      onChange={(e) => {
        setText(e.target.value);
        // Mientras se escribe ("36.", "1234,", "-") se conserva el último valor válido.
        if (!/(^-?$)|[.,]$/.test(e.target.value.trim())) onChange(parseInput(e.target.value));
      }}
    />
  );
}

function numberToInput(v: unknown): string {
  if (typeof v !== "number" || Number.isNaN(v)) return "";
  return String(v).replace(".", ",");
}

/** Acepta "36.000", "36000,50" o "36000.5". */
export function parseInput(raw: string): number {
  return parseEsNumber(raw) ?? 0;
}

function AgesField({ id, field, value, onChange, help, describedBy }: { id: string; field: FieldDef; value: number[]; onChange: (v: unknown) => void; help: React.ReactNode; describedBy?: string }) {
  return (
    <fieldset aria-describedby={describedBy}>
      <legend className="mb-1 font-medium">{field.label}</legend>
      <div className="flex flex-wrap items-center gap-2">
        {value.map((age, i) => (
          <span key={i} className="inline-flex items-center gap-1 rounded-full border border-linea bg-blanco py-1 pl-3 pr-1">
            <label className="sr-only" htmlFor={`${id}-${i}`}>
              Edad del hijo {i + 1}
            </label>
            <input
              id={`${id}-${i}`}
              className="w-10 bg-transparent text-center cifra"
              inputMode="numeric"
              value={age}
              onChange={(e) => onChange(value.map((a, j) => (j === i ? Math.min(25, Math.max(0, Number(e.target.value) || 0)) : a)))}
            />
            <span className="text-sm text-tinta-3">años</span>
            <button type="button" className="ml-1 grid size-7 place-items-center rounded-full hover:bg-linea-suave" aria-label={`Quitar hijo ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
              ×
            </button>
          </span>
        ))}
        {value.length < 10 && (
          <button type="button" className="btn btn-secundario min-h-[36px] px-3 py-1 text-sm" onClick={() => onChange([...value, 5])}>
            Añadir hijo
          </button>
        )}
      </div>
      {help}
    </fieldset>
  );
}

function VatLinesField({ field, value, onChange, help }: { field: FieldDef; value: Array<{ base: number; rate: number }>; onChange: (v: unknown) => void; help: React.ReactNode }) {
  const id = useId();
  return (
    <fieldset>
      <legend className="mb-1 font-medium">{field.label}</legend>
      <div className="space-y-2">
        {value.map((line, i) => (
          <div key={i} className="flex items-center gap-2">
            <label className="sr-only" htmlFor={`${id}-b-${i}`}>
              Base imponible línea {i + 1}
            </label>
            <NumberInput id={`${id}-b-${i}`} className="campo" value={line.base} onChange={(b) => onChange(value.map((l, j) => (j === i ? { ...l, base: b } : l)))} />
            <label className="sr-only" htmlFor={`${id}-r-${i}`}>
              Tipo de IVA línea {i + 1}
            </label>
            <select id={`${id}-r-${i}`} className="campo w-28 shrink-0" value={line.rate} onChange={(e) => onChange(value.map((l, j) => (j === i ? { ...l, rate: Number(e.target.value) } : l)))}>
              {[21, 10, 4, 0].map((r) => (
                <option key={r} value={r}>
                  {r} %
                </option>
              ))}
            </select>
            <span className="cifra hidden w-24 shrink-0 text-right text-sm text-tinta-3 sm:block">{formatEur((line.base * line.rate) / 100)}</span>
            <button type="button" className="grid size-11 shrink-0 place-items-center rounded-sm hover:bg-linea-suave" aria-label={`Quitar línea ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-secundario min-h-[36px] px-3 py-1 text-sm" onClick={() => onChange([...value, { base: 0, rate: 21 }])}>
          Añadir línea
        </button>
      </div>
      {help}
    </fieldset>
  );
}
