"use client";

import { useActionState, useState } from "react";
import { createInvoice, type ActionState } from "@/app/app/actions";
import { parseEsNumber } from "@/lib/es-number";
import { madridIso } from "@/lib/madrid-date";
import { Alert } from "./ui/Alert";
import { formatMoney } from "./ui/money";
import { PremiumSelect } from "./ui/PremiumSelect";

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

const VAT = ["21", "10", "4", "0"].map((r) => ({ value: r, label: `${r} %` }));
const WITHHOLDING = ["0", "7", "15", "19"].map((r) => ({ value: r, label: r === "0" ? "Sin retención" : `${r} %` }));
const DEDUCTIBLE = [
  { value: "pending_review", label: "No estoy seguro (revisar después)" },
  { value: "deductible", label: "Sí, es solo para la actividad" },
  { value: "partial", label: "En parte (uso mixto)" },
  { value: "not_deductible", label: "No" },
];

export function InvoiceForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createInvoice, { ok: false });
  const [direction, setDirection] = useState<"issued" | "received">("issued");
  const [base, setBase] = useState("");
  const [vat, setVat] = useState("21");
  const [wh, setWh] = useState("0");
  const [deductibility, setDeductibility] = useState("pending_review");
  const b = parseEsNumber(base) ?? 0;
  const vatAmount = (b * Number(vat)) / 100;
  const whAmount = direction === "issued" ? (b * Number(wh)) / 100 : 0;
  const total = b + vatAmount - whAmount;
  const err = (k: string) => state.errors?.[k] && <p className="campo-error">{state.errors[k]}</p>;

  return (
    <form action={action} className="space-y-6">
      <fieldset>
        <legend className="campo-etiqueta">¿Qué vas a registrar?</legend>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-linea-suave p-1 sm:inline-grid sm:grid-cols-[auto_auto]">
          {(["issued", "received"] as const).map((d) => (
            <label key={d} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-4 text-center text-[0.95rem] font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-cuadra ${direction === d ? "bg-blanco text-cuadra-oscuro shadow-[0_1px_3px_rgba(20,35,31,0.15)]" : "text-tinta-2 hover:text-tinta"}`}>
              <input type="radio" name="direction" value={d} className="sr-only" checked={direction === d} onChange={() => setDirection(d)} />
              {d === "issued" ? "Ingreso (factura emitida)" : "Gasto (factura recibida)"}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <div>
          <label htmlFor="issue_date" className="campo-etiqueta">Fecha de la factura</label>
          <input id="issue_date" name="issue_date" type="date" required className="campo" defaultValue={madridIso()} />
          {err("issue_date")}
        </div>
        <div>
          <label htmlFor="number" className="campo-etiqueta">Número de factura <span className="campo-opcional">(opcional)</span></label>
          <input id="number" name="number" className="campo" maxLength={40} />
        </div>
        <div>
          <label htmlFor="counterparty_name" className="campo-etiqueta">{direction === "issued" ? "Cliente" : "Proveedor"} <span className="campo-opcional">(opcional)</span></label>
          <input id="counterparty_name" name="counterparty_name" className="campo" maxLength={160} autoComplete="off" />
        </div>
        <div>
          <label htmlFor="counterparty_tax_id" className="campo-etiqueta">NIF o CIF <span className="campo-opcional">(opcional)</span></label>
          <input id="counterparty_tax_id" name="counterparty_tax_id" className="campo" autoCapitalize="characters" maxLength={20} autoComplete="off" aria-describedby="nif-ayuda" />
          <p id="nif-ayuda" className="campo-ayuda">Si lo indicas, aparece en tus libros registro.</p>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="concept" className="campo-etiqueta">Concepto <span className="campo-opcional">(opcional)</span></label>
          <input id="concept" name="concept" className="campo" maxLength={200} />
        </div>
      </div>

      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-3">
        <div>
          <label htmlFor="base" className="campo-etiqueta">Base imponible (sin IVA)</label>
          <input id="base" name="base" inputMode="decimal" required className="campo cifra-tab" value={base} onChange={(e) => setBase(e.target.value)} placeholder="1.250,50" aria-describedby="base-ayuda" />
          <p id="base-ayuda" className="campo-ayuda">Importe en euros, sin el IVA.</p>
          {err("base")}
        </div>
        <PremiumSelect name="vat_rate" label="IVA" options={VAT} value={vat} onChange={setVat} />
        {direction === "issued" ? (
          <PremiumSelect name="withholding_rate" label="Retención de IRPF" options={WITHHOLDING} value={wh} onChange={setWh} hint="Si tu cliente te retiene, indícalo aquí." />
        ) : (
          <input type="hidden" name="withholding_rate" value="0" />
        )}
      </div>

      {direction === "received" && (
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <PremiumSelect name="category" label="Categoría del gasto" options={CATEGORIES.map(([value, label]) => ({ value, label }))} defaultValue="otros" />
          <PremiumSelect name="deductibility" label="¿Es deducible?" options={DEDUCTIBLE} value={deductibility} onChange={setDeductibility} hint="Si no estás seguro, no contará como deducible hasta que lo revises." />
          {deductibility === "partial" && (
            <div>
              <label htmlFor="deductible_share" className="campo-etiqueta">Porcentaje para la actividad</label>
              <div className="flex items-center gap-2">
                <input id="deductible_share" name="deductible_share" type="number" inputMode="numeric" min={1} max={99} step={1} required className="campo w-28" aria-describedby="deductible_share-help" />
                <span aria-hidden>%</span>
              </div>
              <p id="deductible_share-help" className="campo-ayuda">Por ejemplo, 50 si usas el teléfono a medias para trabajo y para ti.</p>
              {err("deductible_share")}
            </div>
          )}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-linea bg-linea sm:grid-cols-4" aria-live="polite" aria-label="Importes de la factura">
        {[
          ["Base", formatMoney(b)],
          [`IVA (${vat} %)`, formatMoney(vatAmount)],
          ["Retención", `− ${formatMoney(whAmount)}`],
          ["Total de la factura", formatMoney(total)],
        ].map(([k, v], i) => (
          <div key={k} className={`min-w-0 bg-blanco p-3 ${i === 3 ? "bg-cuadra-claro/50" : ""}`}>
            <dt className="text-xs font-medium uppercase tracking-wide text-tinta-2">{k}</dt>
            <dd className={`cifra romper mt-0.5 ${i === 3 ? "text-lg font-[750] text-cuadra-oscuro" : "font-semibold"}`}>{v}</dd>
          </div>
        ))}
      </dl>

      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <button className="btn btn-primario w-full sm:w-auto" disabled={pending} aria-busy={pending}>{pending ? "Guardando…" : direction === "issued" ? "Guardar ingreso" : "Guardar gasto"}</button>
    </form>
  );
}
