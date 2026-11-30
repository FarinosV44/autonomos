"use client";

import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { commitImport, previewImport, type CommitResult, type PreviewResult } from "@/app/app/importar/actions";
import { FIELD_LABEL, getPreset, IMPORT_FIELDS, IMPORT_PRESETS, type ImportField, type ImportMapping } from "@/lib/import/presets";
import { formatEur } from "@/lib/format";

type Preview = Extract<PreviewResult, { ok: true }>;

const STATUS: Record<"ok" | "duplicate" | "error", { label: string; cls: string }> = {
  ok: { label: "Lista", cls: "text-cuadra" },
  duplicate: { label: "Duplicada", cls: "text-hacienda-fuerte" },
  error: { label: "Con errores", cls: "text-aviso" },
};

export function ImportWizard({ maxKb, maxRows }: { maxKb: number; maxRows: number }) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [preset, setPreset] = useState("generic");
  const [direction, setDirection] = useState<"auto" | "issued" | "received">("issued");
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<CommitResult, { ok: true }> | null>(null);
  const [pending, start] = useTransition();

  const form = (m: ImportMapping | null) => {
    const f = new FormData();
    if (file) f.set("file", file);
    f.set("preset", preset);
    f.set("direction", direction);
    if (m) f.set("overrides", JSON.stringify(m));
    return f;
  };

  const run = (m: ImportMapping | null) =>
    start(async () => {
      setError(null);
      setDone(null);
      try {
        const r = await previewImport(form(m));
        if (!r.ok) {
          setError(r.error);
          setPreview(null);
          return;
        }
        setPreview(r);
        setMapping(r.mapping);
      } catch {
        setError("No se ha podido leer el archivo. Inténtalo de nuevo.");
      }
    });

  const commit = () =>
    start(async () => {
      setError(null);
      try {
        const r = await commitImport(form(mapping));
        if (!r.ok) setError(r.error);
        else {
          setDone(r);
          setPreview(null);
        }
      } catch {
        setError("No se han podido guardar las facturas. Inténtalo de nuevo.");
      }
    });

  const changeMapping = (field: ImportField, value: string) => {
    if (!mapping) return;
    const next = { ...mapping, [field]: value === "" ? null : Number(value) };
    setMapping(next);
    run(next);
  };

  const presetInfo = getPreset(preset);

  return (
    <div className="space-y-8">
      <form
        className="formulario-tarjeta max-w-2xl space-y-5 p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          setMapping(null);
          run(null);
        }}
        aria-label="Archivo que importar"
      >
        <div>
          <label htmlFor={`${id}-preset`} className="campo-etiqueta">¿De dónde viene el archivo?</label>
          <select id={`${id}-preset`} className="campo" value={preset} onChange={(e) => setPreset(e.target.value)} aria-describedby={`${id}-preset-note`}>
            {IMPORT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <p id={`${id}-preset-note`} className="campo-ayuda">{presetInfo?.note}</p>
        </div>
        <div>
          <label htmlFor={`${id}-dir`} className="campo-etiqueta">¿Qué contiene?</label>
          <select id={`${id}-dir`} className="campo" value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)}>
            <option value="issued">Ingresos (facturas que he emitido)</option>
            <option value="received">Gastos (facturas que he recibido)</option>
            {presetInfo?.detectsDirection && <option value="auto">Detectarlo por las columnas</option>}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-file`} className="campo-etiqueta">Archivo CSV</label>
          <input id={`${id}-file`} type="file" accept=".csv,.txt,text/csv,text/plain" className="campo" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-describedby={`${id}-file-help`} />
          <p id={`${id}-file-help`} className="campo-ayuda">Hasta {maxKb} KB y {maxRows.toLocaleString("es-ES")} filas por archivo. Si tu programa exporta a Excel, guárdalo como CSV.</p>
        </div>
        <button className="btn btn-primario" disabled={!file || pending}>{pending && !preview ? "Leyendo…" : "Ver vista previa"}</button>
      </form>

      <div aria-live="polite">
        {error && <p role="alert" className="max-w-2xl rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">{error}</p>}
        {done && (
          <div className="max-w-2xl rounded-lg border border-cuadra/30 bg-cuadra-claro p-5" data-testid="import-done">
            <p className="font-semibold">Importación terminada</p>
            <p className="mt-1">
              Se han guardado {done.inserted} factura{done.inserted === 1 ? "" : "s"}.
              {done.duplicates > 0 && ` ${done.duplicates} ya estaban registradas y se han omitido.`}
              {done.skippedErrors > 0 && ` ${done.skippedErrors} tenían errores y no se han importado.`}
            </p>
            <p className="mt-2 text-sm text-tinta-2">Los gastos importados quedan «pendientes de revisar»: no cuentan como deducibles hasta que los confirmes.</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <Link href="/app/facturas/" className="btn btn-primario">Ver ingresos y gastos</Link>
              <Link href="/app/impuestos/" className="btn btn-secundario">Ver impuestos</Link>
            </div>
          </div>
        )}
      </div>

      {preview && mapping && (
        <section aria-labelledby={`${id}-prev`} data-testid="import-preview">
          <h2 id={`${id}-prev`} className="text-xl font-semibold">Vista previa</h2>
          {!preview.verified && <p className="mt-2 max-w-3xl rounded-md border border-hacienda bg-hacienda-claro p-3">{preview.presetNote}</p>}
          <p role="status" className="mt-3">
            <strong>{preview.counts.rows}</strong> filas: <strong className="text-cuadra">{preview.counts.ok} listas</strong>
            {preview.counts.withWarnings > 0 && ` (${preview.counts.withWarnings} con avisos)`}, <strong className="text-hacienda-fuerte">{preview.counts.duplicates} duplicadas</strong> y <strong className="text-aviso">{preview.counts.errors} con errores</strong>.
            Se importarán como {preview.direction === "issued" ? "ingresos" : "gastos"}.
          </p>

          <fieldset className="mt-4 max-w-3xl">
            <legend className="font-medium">Columnas del archivo</legend>
            <p className="text-sm text-tinta-3">Comprueba que cada dato apunta a la columna correcta. Al cambiarlo se recalcula la vista previa.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {IMPORT_FIELDS.map((f) => (
                <div key={f}>
                  <label htmlFor={`${id}-m-${f}`} className="text-sm font-medium">{FIELD_LABEL[f]}</label>
                  <select id={`${id}-m-${f}`} className="campo" value={mapping[f] === null ? "" : String(mapping[f])} onChange={(e) => changeMapping(f, e.target.value)} disabled={pending}>
                    <option value="">No importar</option>
                    {preview.headers.map((h, i) => (
                      <option key={i} value={i}>{`${i + 1}. ${h || "(sin nombre)"}`}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </fieldset>

          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[52rem] border-collapse text-sm">
              <caption className="sr-only">Vista previa de las filas del archivo</caption>
              <thead>
                <tr className="border-b border-linea text-left text-tinta-2">
                  {["Fila", "Estado", "Fecha", "Número", "Cliente o proveedor", "Base", "IVA", "Total", "Avisos y errores"].map((h) => (
                    <th key={h} scope="col" className="px-2 py-2 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} className="border-b border-linea-suave align-top">
                    <th scope="row" className="px-2 py-2 text-left font-normal">{r.line}</th>
                    <td className={`px-2 py-2 font-medium ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</td>
                    <td className="cifra whitespace-nowrap px-2 py-2">{r.preview.date}</td>
                    <td className="px-2 py-2">{r.preview.number}</td>
                    <td className="px-2 py-2">{r.preview.counterparty}</td>
                    <td className="cifra whitespace-nowrap px-2 py-2 text-right">{r.preview.baseCents === null ? "—" : formatEur(r.preview.baseCents / 100)}</td>
                    <td className="cifra px-2 py-2 text-right">{r.preview.vatRate === null ? "—" : `${r.preview.vatRate} %`}</td>
                    <td className="cifra whitespace-nowrap px-2 py-2 text-right">{r.preview.totalCents === null ? "—" : formatEur(r.preview.totalCents / 100)}</td>
                    <td className="px-2 py-2">
                      <ul className="space-y-0.5">
                        {r.status === "duplicate" && <li>Es un duplicado de {r.duplicateOf}: no se importará.</li>}
                        {r.errors.map((e) => <li key={e} className="text-aviso">{e}</li>)}
                        {r.warnings.map((w) => <li key={w} className="text-tinta-2">{w}</li>)}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.truncated && <p className="mt-2 text-sm text-tinta-3">Se muestran las primeras {preview.rows.length} filas; la importación incluye todas las listas del archivo.</p>}

          <div className="mt-6 max-w-2xl">
            <p className="text-tinta-2">Se guardarán como facturas confirmadas, con el IVA, la retención y el total calculados igual que si las escribieras a mano. Las duplicadas y las que tienen errores no se importan.</p>
            <button type="button" className="btn btn-primario mt-3" disabled={pending || preview.counts.ok === 0} onClick={commit}>
              {pending ? "Importando…" : `Importar ${preview.counts.ok} factura${preview.counts.ok === 1 ? "" : "s"}`}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
