"use client";

import { useId, useState, useTransition } from "react";
import { importStatement, previewStatement, type ImportOutcome, type PreviewMovement, type StatementPreview } from "@/app/app/conciliacion/actions";
import { BANK_FIELDS, BANK_FIELD_LABEL, type BankField, type BankMapping } from "@/lib/bank";
import { Alert } from "./ui/Alert";
import { Card } from "./ui/Card";
import { DataTable, type Column } from "./ui/DataTable";
import { AppIcon } from "./ui/icons";
import { formatCents, shortDate } from "./ui/money";
import { PremiumSelect } from "./ui/PremiumSelect";

type Preview = Extract<StatementPreview, { ok: true }>;

const SOURCE_NAME = { norma43: "Norma 43 (Cuaderno 43 de la AEB)", csv: "CSV del banco" } as const;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("es-ES")} ${n === 1 ? one : many}`;

/** Sube un extracto, enseña qué se ha entendido (formato, columnas, primeros movimientos) y lo guarda tras confirmarlo. */
export function BankImporter({ maxKb, maxMovements, initialPreview }: { maxKb: number; maxMovements: number; /** Solo para la vista previa de pruebas (UI_PREVIEW): arranca en el paso de revisión. */ initialPreview?: Preview }) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<BankMapping | null>(initialPreview?.csv?.mapping ?? null);
  const [preview, setPreview] = useState<Preview | null>(initialPreview ?? null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<ImportOutcome, { ok: true }> | null>(null);
  const [pending, start] = useTransition();

  const form = (m: BankMapping | null) => {
    const f = new FormData();
    if (file) f.set("file", file);
    if (m) f.set("overrides", JSON.stringify(m));
    return f;
  };

  const run = (m: BankMapping | null) =>
    start(async () => {
      setError(null);
      setDone(null);
      try {
        const r = await previewStatement(form(m));
        if (!r.ok) {
          setError(r.error);
          setPreview(null);
          return;
        }
        setPreview(r);
        setMapping(r.csv?.mapping ?? null);
      } catch {
        setError("No se ha podido leer el archivo. Inténtalo de nuevo.");
      }
    });

  const save = () =>
    start(async () => {
      setError(null);
      try {
        const r = await importStatement(form(mapping));
        if (!r.ok) setError(r.error);
        else {
          setDone(r);
          setPreview(null);
        }
      } catch {
        setError("No se ha podido guardar el extracto. Inténtalo de nuevo.");
      }
    });

  const changeMapping = (field: BankField, value: string) => {
    if (!mapping) return;
    const next = { ...mapping, [field]: value === "" ? null : Number(value) };
    setMapping(next);
    run(next);
  };

  const columns: Column<PreviewMovement & { n: number }>[] = [
    { key: "fecha", header: "Fecha valor", primary: true, rowHeader: true, className: "whitespace-nowrap cifra-tab", cell: (r) => shortDate(r.valueDate) },
    { key: "importe", header: "Importe", align: "right", className: "whitespace-nowrap cifra-tab", cell: (r) => <span className={r.amountCents < 0 ? "text-tinta" : "text-cuadra-oscuro"}>{formatCents(r.amountCents)}</span> },
    { key: "sentido", header: "Tipo", className: "whitespace-nowrap", cell: (r) => (r.amountCents < 0 ? "Cargo (sale)" : "Abono (entra)") },
    { key: "concepto", header: "Concepto", className: "min-w-[14rem] max-w-[26rem] break-words", cell: (r) => r.concept || "—" },
  ];

  return (
    <div className="space-y-6">
      <Card title="Sube el extracto del banco" description={`Norma 43 o CSV, de hasta ${maxKb} KB y ${maxMovements.toLocaleString("es-ES")} movimientos. Descárgalo desde la banca online de tu banco (suele estar en «Extractos» o «Movimientos»).`}>
        <form
          className="grid max-w-3xl gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setMapping(null);
            run(null);
          }}
          aria-label="Extracto bancario que subir"
        >
          <div>
            <label htmlFor={`${id}-file`} className="campo-etiqueta">Archivo del extracto</label>
            <input
              id={`${id}-file`}
              type="file"
              accept=".csv,.txt,.n43,.q43,.c43,.aeb,text/csv,text/plain"
              className="campo cursor-pointer py-2.5 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-cuadra-claro file:px-3.5 file:py-2 file:font-semibold file:text-cuadra-oscuro"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <div>
            <button className="btn btn-primario w-full sm:w-auto" disabled={!file || pending} aria-busy={pending && !preview}>
              {pending && !preview ? "Leyendo el extracto…" : "Leer el extracto"}
            </button>
          </div>
        </form>
        <ul className="mt-5 max-w-3xl space-y-1.5 border-t border-linea-suave pt-4 text-[0.95rem] text-tinta-2">
          <li className="flex gap-2"><AppIcon name="check" className="mt-1 size-4 shrink-0 text-cuadra" />Reconocemos el formato solos. En un CSV tú confirmas qué columna es cada dato antes de guardar.</li>
          <li className="flex gap-2"><AppIcon name="check" className="mt-1 size-4 shrink-0 text-cuadra" />Si subes extractos que se solapan, los movimientos repetidos se detectan y no se duplican.</li>
          <li className="flex gap-2"><AppIcon name="shield" className="mt-1 size-4 shrink-0 text-cuadra" />No nos conectamos a tu banco ni guardamos el archivo: solo los movimientos (fecha, importe y concepto) y una etiqueta de la cuenta con sus cuatro últimas cifras.</li>
        </ul>
      </Card>

      <div aria-live="polite" className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {done && (
          <Alert tone="success" testId="bank-import-done" title="Extracto guardado">
            {done.inserted > 0
              ? `Hemos guardado ${plural(done.inserted, "movimiento nuevo", "movimientos nuevos")}.`
              : "No había movimientos nuevos: todos estaban ya guardados."}
            {done.duplicates > 0 && done.inserted > 0 ? ` ${plural(done.duplicates, "ya estaba guardado y se ha omitido", "ya estaban guardados y se han omitido")}.` : ""}
            {done.inserted > 0 ? " Más abajo tienes las coincidencias propuestas con tus facturas pendientes." : ""}
          </Alert>
        )}
      </div>

      {preview && (
        <section aria-labelledby={`${id}-prev`} data-testid="bank-preview" className="space-y-5">
          <h2 id={`${id}-prev`} className="text-xl font-[700]">Esto es lo que hemos entendido</h2>
          <p role="status" className="text-tinta-2">
            Formato: <strong className="text-tinta">{SOURCE_NAME[preview.source]}</strong>. {plural(preview.movements, "movimiento", "movimientos")}
            {preview.accounts.length > 1 ? ` en ${preview.accounts.length} cuentas` : ""}: entran <strong className="text-cuadra-oscuro">{formatCents(preview.incomeCents)}</strong> y salen <strong className="text-tinta">{formatCents(preview.outgoingCents)}</strong>.
            {preview.accounts.length === 1 && preview.accounts[0].label ? ` Cuenta ${preview.accounts[0].label}, del ${shortDate(preview.accounts[0].from)} al ${shortDate(preview.accounts[0].to)}.` : ""}
          </p>
          {preview.warnings.length > 0 && (
            <Alert tone="warn" title="Revisa estos avisos">
              <ul className="list-disc space-y-0.5 pl-5">{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </Alert>
          )}
          {preview.rowErrorCount > 0 && (
            <Alert tone="error" title={`${plural(preview.rowErrorCount, "fila no se ha podido leer", "filas no se han podido leer")} y no se guardarán`}>
              <ul className="list-disc space-y-0.5 pl-5">
                {preview.rowErrors.map((r) => <li key={`${r.line}-${r.message}`}>Fila {r.line}: {r.message}</li>)}
              </ul>
              {preview.rowErrorCount > preview.rowErrors.length && <p className="mt-1">Y {preview.rowErrorCount - preview.rowErrors.length} más.</p>}
            </Alert>
          )}

          {preview.csv && mapping && (
            <Card title="Columnas del archivo" description="Comprueba que cada dato apunta a la columna correcta. Si hay columnas de cargo y de abono se usan esas; si no, la de importe (con signo, o sin signo y con una columna D/H). Solo se admiten cuentas en euros. Al cambiarlo, la vista previa se recalcula." headingLevel={3}>
              <fieldset className="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3" disabled={pending}>
                <legend className="sr-only">Columnas del archivo</legend>
                {BANK_FIELDS.map((f) => (
                  <PremiumSelect
                    key={f}
                    label={BANK_FIELD_LABEL[f]}
                    compact
                    value={mapping[f] === null ? "" : String(mapping[f])}
                    onChange={(v) => changeMapping(f, v)}
                    searchPlaceholder="Buscar columna…"
                    options={[{ value: "", label: "No usar" }, ...preview.csv!.headers.map((h, i) => ({ value: String(i), label: `${i + 1}. ${h || "(sin nombre)"}` }))]}
                  />
                ))}
              </fieldset>
            </Card>
          )}

          <DataTable caption="Primeros movimientos del extracto" columns={columns} rows={preview.rows.map((r, n) => ({ ...r, n }))} rowKey={(r) => String(r.n)} minWidth="min-w-[40rem]" cardsBelow="lg" />
          {preview.movements > preview.rows.length && <p className="text-sm text-tinta-3">Se muestran los primeros {preview.rows.length}; se guardan todos los del archivo.</p>}

          <Card surface="muted" title={`Guardar ${plural(preview.movements, "movimiento", "movimientos")}`} description="Se guardan solo para proponerte coincidencias con tus facturas. No cambia ninguna factura hasta que tú confirmes cada coincidencia." headingLevel={3}>
            <button type="button" className="btn btn-primario w-full sm:w-auto" disabled={pending || preview.movements === 0} aria-busy={pending} onClick={save}>
              {pending ? "Guardando…" : `Guardar ${plural(preview.movements, "movimiento", "movimientos")}`}
            </button>
          </Card>
        </section>
      )}
    </div>
  );
}
