"use client";

import { type AmortizationResult, type AssetKind, type CalculationResult, calculateAmortization, explainResult } from "@cuadra/tax-engine";
import { useId, useMemo, useState } from "react";
import {
  AMORT_DEFAULTS,
  AMORT_FIELDS,
  AMORT_VEHICLE_USE_OPTIONS,
  AMORT_YEARS_HELP,
  type AmortValues,
  defaultVatNonDeductible,
  toAmortizationInput,
} from "@/content/amortizacion";
import { formatDate, formatEurGrouped } from "@/lib/format";
import { Field } from "./Calculator";
import { ResultDetails } from "./ResultDetails";

type Values = AmortValues & Record<string, unknown>;

const cents = (c: number) => formatEurGrouped(c / 100);

/** Campos que no se muestran según el tipo de bien: en un vehículo el uso es exclusivo o mixto, no un porcentaje. */
function visible(name: string, v: AmortValues): boolean {
  if (name === "businessUsePercent") return v.kind !== "vehiculo";
  return true;
}

/**
 * Calculadora de amortización de una compra. Calcula con el motor fiscal en el navegador (los datos no salen del dispositivo):
 * es el mismo `calculateAmortization` que usan /app/informes/amortizaciones/, la API REST y el servidor MCP.
 */
export function Amortizacion() {
  const [values, setValues] = useState<AmortValues>(AMORT_DEFAULTS);
  const dateId = useId();
  const vehicleId = useId();

  const { result, error } = useMemo(() => {
    try {
      return { result: calculateAmortization(toAmortizationInput(values)), error: null as string | null };
    } catch (e) {
      const msg = e instanceof Error && !/^\[|^\{/.test(e.message) && e.message.length < 140 ? e.message : "Revisa los datos: algún importe, porcentaje o fecha no tiene un valor válido.";
      return { result: null, error: msg };
    }
  }, [values]);

  const set = (name: string, v: unknown) =>
    setValues((prev) => {
      const next = { ...prev, [name]: v } as AmortValues;
      // Al cambiar el tipo de bien se propone su IVA no deducible habitual (50 % en vehículos, 0 % en el resto).
      if (name === "kind") next.vatNonDeductiblePercent = defaultVatNonDeductible(v as AssetKind);
      return next;
    });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
      <form className="formulario-tarjeta space-y-5 self-start p-5 sm:p-6" onSubmit={(e) => e.preventDefault()} aria-label="Datos de la compra">
        {AMORT_FIELDS.slice(0, 1).map((f) => (
          <Field key={f.name} field={f} value={(values as Values)[f.name]} onChange={(v) => set(f.name, v)} />
        ))}
        <div>
          <label htmlFor={dateId} className="campo-etiqueta">
            Fecha en que lo pones en funcionamiento
          </label>
          <input id={dateId} type="date" className="campo" min="2025-01-01" max="2100-12-31" value={values.inServiceDate} onChange={(e) => set("inServiceDate", e.target.value)} aria-describedby={`${dateId}-help`} />
          <p id={`${dateId}-help`} className="campo-ayuda">
            No es la fecha de la factura ni la del pago. {AMORT_YEARS_HELP}
          </p>
        </div>
        {AMORT_FIELDS.slice(1)
          .filter((f) => visible(f.name, values))
          .map((f) => (
            <Field key={f.name} field={f} value={(values as Values)[f.name]} onChange={(v) => set(f.name, v)} />
          ))}
        {values.kind === "vehiculo" && (
          <div>
            <label htmlFor={vehicleId} className="campo-etiqueta">
              Uso del vehículo
            </label>
            <select id={vehicleId} className="campo" value={values.vehicleUse} onChange={(e) => set("vehicleUse", e.target.value)} aria-describedby={`${vehicleId}-help`}>
              {AMORT_VEHICLE_USE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <p id={`${vehicleId}-help`} className="campo-ayuda">
              En el IRPF un turismo solo se amortiza si es de uso exclusivo; con uso mixto no es deducible, y no hay un porcentaje intermedio.
            </p>
          </div>
        )}
        <button type="button" className="text-sm text-tinta-3 underline underline-offset-4 hover:text-tinta" onClick={() => setValues(AMORT_DEFAULTS)}>
          Restablecer valores
        </button>
      </form>

      <section id="resultado" aria-live="polite" aria-label="Resultado" className="scroll-mt-20 space-y-5">
        {error && (
          <div role="alert" data-testid="calc-error" className="rounded-md border border-aviso bg-aviso-claro p-4 text-aviso">
            {error}
          </div>
        )}
        {result && <Result result={result} />}
      </section>
    </div>
  );
}

function Result({ result }: { result: CalculationResult<AmortizationResult> }) {
  const asset = result.result.assets[0]!;
  const year = result.result.fiscalYear;
  const total = asset.schedule.reduce((a, r) => a + r.deductibleCents, 0);
  const explanations = useMemo(() => explainResult(result), [result]);
  const free = asset.method === "free";
  return (
    <>
      <div className="rounded-lg border border-linea bg-blanco p-5 sm:p-6" data-testid="amort-headline">
        <p className="text-sm text-tinta-2">Deduces en {year}</p>
        <p className="cifra mt-1 text-4xl font-[750] text-tinta" data-testid="amort-year">
          {cents(asset.yearDeductibleCents)}
        </p>
        {asset.notStarted ? (
          <p className="mt-2 text-tinta-2">El bien entra en funcionamiento el {formatDate(asset.inServiceDate)}: no amortiza en {year}. El cuadro de abajo empieza en su primer año.</p>
        ) : (
          <p className="mt-2 text-tinta-2">
            {free
              ? `Libertad de amortización: el bien se deduce entero en el año en que se pone en funcionamiento (valor unitario de ${cents(asset.unitCostCents)}).`
              : `Amortización lineal al ${asset.coefficientPercent} % anual (máximo de la tabla: ${asset.maxCoefficientPercent} %), con ${asset.schedule[0]?.year === year ? `${asset.schedule[0].days} de ${asset.schedule[0].daysInYear} días` : "el año completo"} en ${year}.`}
          </p>
        )}
        <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-linea-suave pt-4">
          <div>
            <dt className="text-sm text-tinta-2">Coste que se amortiza</dt>
            <dd className="cifra text-lg font-semibold">{cents(asset.costCents)}</dd>
          </div>
          <div>
            <dt className="text-sm text-tinta-2">Total deducible en todos los años</dt>
            <dd className="cifra text-lg font-semibold">{cents(total)}</dd>
          </div>
        </dl>
        {asset.freeDeniedReason && <p className="mt-3 text-sm text-tinta-2">No se aplica la libertad de amortización porque {asset.freeDeniedReason}.</p>}
      </div>

      <div className="rounded-lg border border-linea bg-blanco">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Cuadro de amortización año a año">
          <table className="w-full min-w-[34rem] border-collapse text-left text-[0.95rem]" data-testid="amort-table">
            <caption className="p-4 text-left text-sm text-tinta-2 sm:px-6">Cuadro año a año</caption>
            <thead>
              <tr className="border-y border-linea text-sm text-tinta-2">
                <th scope="col" className="px-4 py-2 font-medium sm:pl-6">
                  Año
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Días en uso
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Amortización del bien
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Deducible
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium sm:pr-6">
                  Pendiente al cierre
                </th>
              </tr>
            </thead>
            <tbody>
              {asset.schedule.map((r) => (
                <tr key={r.year} className={`border-b border-linea-suave last:border-0 ${r.year === year ? "bg-cuadra-claro/50" : ""}`}>
                  <th scope="row" className="px-4 py-2 font-medium sm:pl-6">
                    {r.year}
                  </th>
                  <td className="cifra px-4 py-2">
                    {r.days} de {r.daysInYear}
                  </td>
                  <td className="cifra px-4 py-2 text-right">{cents(r.grossCents)}</td>
                  <td className="cifra px-4 py-2 text-right font-semibold">{cents(r.deductibleCents)}</td>
                  <td className="cifra px-4 py-2 text-right sm:pr-6">{cents(r.pendingCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-linea-suave p-4 text-sm text-tinta-2 sm:px-6">
          «Deducible» es lo que resta de tu beneficio ese año. El ahorro en el IRPF es esa cifra por tu tipo de gravamen, que depende de todo tu año.
        </p>
      </div>

      <div className="rounded-lg border border-linea bg-blanco">
        <ResultDetails result={result as CalculationResult<unknown>} explanations={explanations} />
      </div>
    </>
  );
}
