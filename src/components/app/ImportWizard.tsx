"use client";

import { useId, useState, useTransition } from "react";
import { commitImport, previewImport, type CommitResult, type PreviewResult } from "@/app/app/importar/actions";
import { AppLink } from "@/components/app/ui/AppLink";
import { FIELD_LABEL, getPreset, IMPORT_FIELDS, IMPORT_PRESETS, type ImportField, type ImportMapping } from "@/lib/import/presets";
import { Alert } from "./ui/Alert";
import { Card } from "./ui/Card";
import { DataTable, type Column } from "./ui/DataTable";
import { AppIcon } from "./ui/icons";
import { formatMoney } from "./ui/money";
import { Pill, type PillTone } from "./ui/Pill";
import { PremiumSelect } from "./ui/PremiumSelect";

type Preview = Extract<PreviewResult, { ok: true }>;
type PreviewRow = Preview["rows"][number];

const STATUS: Record<PreviewRow["status"], { label: string; tone: PillTone }> = {
  ok: { label: "Lista", tone: "ok" },
  duplicate: { label: "Duplicada", tone: "warn" },
  error: { label: "Con errores", tone: "stop" },
};

function Steps({ current }: { current: 1 | 2 | 3 }) {
  const steps = ["Elegir el archivo", "Revisar la vista previa", "Importar"];
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Pasos de la importación">
      {steps.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const here = n === current;
        return (
          <li key={label} aria-current={here ? "step" : undefined} className={`flex items-center gap-2 text-[0.95rem] ${here ? "font-semibold text-tinta" : done ? "text-cuadra-oscuro" : "text-tinta-3"}`}>
            <span aria-hidden className={`grid size-7 place-items-center rounded-full text-sm font-bold ${here ? "bg-cuadra text-white" : done ? "bg-cuadra-claro text-cuadra-oscuro" : "bg-linea-suave text-tinta-3"}`}>
              {done ? <AppIcon name="check" className="size-4" strokeWidth={2.6} /> : n}
            </span>
            {label}
            {done && <span className="sr-only"> (hecho)</span>}
          </li>
        );
      })}
    </ol>
  );
}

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
  const step: 1 | 2 | 3 = done ? 3 : preview ? 2 : 1;

  const columns: Column<PreviewRow>[] = [
    { key: "fila", header: "Fila", primary: true, rowHeader: true, className: "whitespace-nowrap", cell: (r) => <>Fila {r.line}</> },
    { key: "estado", header: "Estado", className: "whitespace-nowrap", cell: (r) => <Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill> },
    { key: "fecha", header: "Fecha", className: "whitespace-nowrap cifra-tab", cell: (r) => r.preview.date },
    { key: "numero", header: "Número", cell: (r) => r.preview.number || "—" },
    { key: "parte", header: "Cliente o proveedor", className: "min-w-[12rem] max-w-[18rem]", cell: (r) => r.preview.counterparty || "—" },
    { key: "base", header: "Base", align: "right", cell: (r) => (r.preview.baseCents === null ? "—" : formatMoney(r.preview.baseCents / 100)) },
    { key: "iva", header: "IVA", align: "right", cell: (r) => (r.preview.vatRate === null ? "—" : `${r.preview.vatRate} %`) },
    { key: "total", header: "Total", align: "right", cell: (r) => (r.preview.totalCents === null ? "—" : formatMoney(r.preview.totalCents / 100)) },
    {
      key: "avisos",
      header: "Avisos y errores",
      className: "min-w-[14rem]",
      cell: (r) =>
        r.status === "ok" && r.errors.length === 0 && r.warnings.length === 0 ? (
          <span className="text-tinta-3">—</span>
        ) : (
          <ul className="space-y-0.5 text-sm">
            {r.status === "duplicate" && <li>Es un duplicado de {r.duplicateOf}: no se importará.</li>}
            {r.errors.map((e) => <li key={e} className="font-medium text-aviso">{e}</li>)}
            {r.warnings.map((w) => <li key={w} className="text-tinta-2">{w}</li>)}
          </ul>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <Steps current={step} />

      <Card title="¿Qué archivo quieres importar?" description={`CSV de hasta ${maxKb} KB y ${maxRows.toLocaleString("es-ES")} filas. Si tu programa exporta a Excel, guárdalo antes como CSV.`}>
        <form
          className="grid max-w-3xl gap-x-5 gap-y-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            setMapping(null);
            run(null);
          }}
          aria-label="Archivo que importar"
        >
          <PremiumSelect label="¿De dónde viene?" value={preset} onChange={setPreset} options={IMPORT_PRESETS.map((p) => ({ value: p.id, label: p.name }))} hint={presetInfo?.note} />
          <PremiumSelect
            label="¿Qué contiene?"
            value={direction}
            onChange={(v) => setDirection(v as typeof direction)}
            options={[
              { value: "issued", label: "Ingresos (facturas que he emitido)" },
              { value: "received", label: "Gastos (facturas que he recibido)" },
              ...(presetInfo?.detectsDirection ? [{ value: "auto", label: "Detectarlo por las columnas" }] : []),
            ]}
          />
          <div className="sm:col-span-2">
            <label htmlFor={`${id}-file`} className="campo-etiqueta">Archivo CSV</label>
            <input
              id={`${id}-file`}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="campo cursor-pointer py-2.5 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-cuadra-claro file:px-3.5 file:py-2 file:font-semibold file:text-cuadra-oscuro"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="sm:col-span-2">
            <button className="btn btn-primario w-full sm:w-auto" disabled={!file || pending} aria-busy={pending && !preview}>
              {pending && !preview ? "Leyendo el archivo…" : "Ver vista previa"}
            </button>
          </div>
        </form>
        <ul className="mt-5 max-w-3xl space-y-1.5 border-t border-linea-suave pt-4 text-[0.95rem] text-tinta-2">
          <li className="flex gap-2"><AppIcon name="check" className="mt-1 size-4 text-cuadra" />Necesitamos al menos la fecha, la base imponible (o el total) y el tipo de IVA (o la cuota).</li>
          <li className="flex gap-2"><AppIcon name="check" className="mt-1 size-4 text-cuadra" />Importas ingresos o gastos en cada archivo. Los gastos quedan por revisar hasta que los confirmes.</li>
          <li className="flex gap-2"><AppIcon name="shield" className="mt-1 size-4 text-cuadra" />Leemos el archivo en nuestro servidor y no lo guardamos: solo se registran las facturas que confirmes.</li>
        </ul>
      </Card>

      <div aria-live="polite" className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {done && (
          <Card surface="tint" testId="import-done" title="Importación terminada">
            <p className="text-tinta-2">
              Hemos guardado {done.inserted} factura{done.inserted === 1 ? "" : "s"}.
              {done.duplicates > 0 && ` ${done.duplicates} ya estaban registradas y se han omitido.`}
              {done.skippedErrors > 0 && ` ${done.skippedErrors} tenían errores y no se han importado.`}
            </p>
            <p className="mt-2 text-sm text-tinta-2">Los gastos importados quedan «por revisar»: no cuentan como deducibles hasta que los confirmes.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <AppLink href="/app/facturas/?filtro=revisar" className="btn btn-primario">Revisar los gastos</AppLink>
              <AppLink href="/app/facturas/" className="btn btn-secundario">Ver ingresos y gastos</AppLink>
              <AppLink href="/app/impuestos/" className="btn btn-secundario">Ver impuestos</AppLink>
            </div>
          </Card>
        )}
      </div>

      {preview && mapping && (
        <section aria-labelledby={`${id}-prev`} data-testid="import-preview" className="space-y-5">
          <h2 id={`${id}-prev`} className="text-xl font-[700]">Vista previa</h2>
          {!preview.verified && <Alert tone="warn">{preview.presetNote}</Alert>}
          <p role="status" className="text-tinta-2">
            <strong className="text-tinta">{preview.counts.rows}</strong> filas: <strong className="text-cuadra-oscuro">{preview.counts.ok} listas</strong>
            {preview.counts.withWarnings > 0 && ` (${preview.counts.withWarnings} con avisos)`}, <strong className="text-hacienda-fuerte">{preview.counts.duplicates} duplicadas</strong> y <strong className="text-aviso">{preview.counts.errors} con errores</strong>.
            {" "}Se importarán como {preview.direction === "issued" ? "ingresos" : "gastos"}.
          </p>

          <Card title="Columnas del archivo" description="Comprueba que cada dato apunta a la columna correcta. Al cambiarlo, la vista previa se recalcula." headingLevel={3}>
            <fieldset className="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3" disabled={pending}>
              <legend className="sr-only">Columnas del archivo</legend>
              {IMPORT_FIELDS.map((f) => (
                <PremiumSelect
                  key={f}
                  label={FIELD_LABEL[f]}
                  compact
                  value={mapping[f] === null ? "" : String(mapping[f])}
                  onChange={(v) => changeMapping(f, v)}
                  searchPlaceholder="Buscar columna…"
                  options={[{ value: "", label: "No importar" }, ...preview.headers.map((h, i) => ({ value: String(i), label: `${i + 1}. ${h || "(sin nombre)"}` }))]}
                />
              ))}
            </fieldset>
          </Card>

          <DataTable caption="Vista previa de las filas del archivo" columns={columns} rows={preview.rows} rowKey={(r) => String(r.line)} minWidth="min-w-[56rem]" cardsBelow="lg" />
          {preview.truncated && <p className="text-sm text-tinta-3">Se muestran las primeras {preview.rows.length} filas; la importación incluye todas las listas del archivo.</p>}

          <Card surface="muted" title={`Importar ${preview.counts.ok} factura${preview.counts.ok === 1 ? "" : "s"}`} description="Se guardan como facturas confirmadas, con el IVA, la retención y el total calculados igual que si las escribieras a mano. Las duplicadas y las que tienen errores no se importan." headingLevel={3}>
            <button type="button" className="btn btn-primario w-full sm:w-auto" disabled={pending || preview.counts.ok === 0} aria-busy={pending} onClick={commit}>
              {pending ? "Importando…" : `Importar ${preview.counts.ok} factura${preview.counts.ok === 1 ? "" : "s"}`}
            </button>
          </Card>
        </section>
      )}
    </div>
  );
}
