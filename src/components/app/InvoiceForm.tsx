"use client";

import { useActionState, useState } from "react";
import { createInvoice, type ActionState } from "@/app/app/actions";
import { parseEsNumber } from "@/lib/es-number";
import { madridIso } from "@/lib/madrid-date";
import { formatEur } from "@/lib/format";

const CATEGORIES = [
  ["material", "Material y suministros de oficina"],
  ["software", "Software y suscripciones"],
  ["equipos", "Equipos informáticos"],
  ["gestoria", "Gestoría y servicios profesionales"],
  ["alquiler", "Alquiler de local"],
  ["suministros", "Luz, agua, internet y teléfono"],
  ["vehiculo", "Vehículo y desplazamientos"],
  ["dietas", "Comidas y dietas"],
  ["formacion", "Formación"],
  ["publicidad", "Publicidad y marketing"],
  ["cuota_autonomos", "Cuota de autónomos"],
  ["otros", "Otros"],
] as const;

export function InvoiceForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createInvoice, { ok: false });
  const [direction, setDirection] = useState<"issued" | "received">("issued");
  const [base, setBase] = useState("");
  const [vat, setVat] = useState("21");
  const [wh, setWh] = useState("0");
  const [deductibility, setDeductibility] = useState("pending_review");
  const b = parseEsNumber(base) ?? 0;
  const total = b + (b * Number(vat)) / 100 - (direction === "issued" ? (b * Number(wh)) / 100 : 0);
  const err = (k: string) => state.errors?.[k] && <p className="mt-1 text-sm text-aviso">{state.errors[k]}</p>;

  return (
    <form action={action} className="space-y-4 rounded-lg border border-linea bg-blanco p-5">
      <fieldset>
        <legend className="sr-only">Tipo</legend>
        <div className="inline-flex rounded-md border border-linea p-1">
          {(["issued", "received"] as const).map((d) => (
            <label key={d} className={`cursor-pointer rounded px-4 py-2 ${direction === d ? "bg-cuadra text-white" : "text-tinta-2"}`}>
              <input type="radio" name="direction" value={d} className="sr-only" checked={direction === d} onChange={() => setDirection(d)} />
              {d === "issued" ? "Ingreso (factura emitida)" : "Gasto (factura recibida)"}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="issue_date" className="mb-1 block font-medium">Fecha</label>
          <input id="issue_date" name="issue_date" type="date" required className="campo" defaultValue={madridIso()} />
          {err("issue_date")}
        </div>
        <div>
          <label htmlFor="number" className="mb-1 block font-medium">Número de factura</label>
          <input id="number" name="number" className="campo" />
        </div>
        <div>
          <label htmlFor="counterparty_name" className="mb-1 block font-medium">{direction === "issued" ? "Cliente" : "Proveedor"}</label>
          <input id="counterparty_name" name="counterparty_name" className="campo" />
        </div>
        <div>
          <label htmlFor="counterparty_tax_id" className="mb-1 block font-medium">NIF</label>
          <input id="counterparty_tax_id" name="counterparty_tax_id" className="campo" autoCapitalize="characters" />
        </div>
        <div>
          <label htmlFor="base" className="mb-1 block font-medium">Base imponible (sin IVA)</label>
          <input id="base" name="base" inputMode="decimal" required className="campo" value={base} onChange={(e) => setBase(e.target.value)} />
          {err("base")}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="vat_rate" className="mb-1 block font-medium">IVA</label>
            <select id="vat_rate" name="vat_rate" className="campo" value={vat} onChange={(e) => setVat(e.target.value)}>
              {["21", "10", "4", "0"].map((r) => <option key={r} value={r}>{r} %</option>)}
            </select>
          </div>
          {direction === "issued" ? (
            <div>
              <label htmlFor="withholding_rate" className="mb-1 block font-medium">Retención</label>
              <select id="withholding_rate" name="withholding_rate" className="campo" value={wh} onChange={(e) => setWh(e.target.value)}>
                {["0", "7", "15", "19"].map((r) => <option key={r} value={r}>{r} %</option>)}
              </select>
            </div>
          ) : (
            <input type="hidden" name="withholding_rate" value="0" />
          )}
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="concept" className="mb-1 block font-medium">Concepto</label>
          <input id="concept" name="concept" className="campo" />
        </div>
        {direction === "received" && (
          <>
            <div>
              <label htmlFor="category" className="mb-1 block font-medium">Categoría</label>
              <select id="category" name="category" className="campo" defaultValue="otros">
                {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="deductibility" className="mb-1 block font-medium">¿Es deducible?</label>
              <select id="deductibility" name="deductibility" className="campo" value={deductibility} onChange={(e) => setDeductibility(e.target.value)}>
                <option value="pending_review">No estoy seguro (revisar)</option>
                <option value="deductible">Sí, es solo para la actividad</option>
                <option value="partial">En parte (uso mixto)</option>
                <option value="not_deductible">No</option>
              </select>
              <p className="mt-1 text-sm text-tinta-3">Si no estás seguro, no contará como deducible hasta revisarlo.</p>
            </div>
            {deductibility === "partial" && (
              <div>
                <label htmlFor="deductible_share" className="mb-1 block font-medium">Porcentaje para la actividad</label>
                <div className="flex items-center gap-2">
                  <input id="deductible_share" name="deductible_share" type="number" inputMode="numeric" min={1} max={99} step={1} required className="campo w-28" aria-describedby="deductible_share-help" />
                  <span aria-hidden>%</span>
                </div>
                <p id="deductible_share-help" className="mt-1 text-sm text-tinta-3">Por ejemplo, 50 si usas el teléfono a medias para trabajo y para ti.</p>
                {err("deductible_share")}
              </div>
            )}
          </>
        )}
      </div>
      <p className="cifra text-tinta-2">Total de la factura: <strong className="text-tinta">{formatEur(total)}</strong></p>
      {state.message && <p role="status" className={state.ok ? "text-cuadra" : "text-aviso"}>{state.message}</p>}
      <button className="btn btn-primario" disabled={pending}>{pending ? "Guardando…" : direction === "issued" ? "Guardar ingreso" : "Guardar gasto"}</button>
    </form>
  );
}
