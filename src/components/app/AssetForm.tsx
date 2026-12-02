"use client";

import { useActionState, useState } from "react";
import { ASSET_KINDS, ASSET_KIND_LABELS, type AssetKind } from "@cuadra/tax-engine";
import { saveAsset, type AssetState } from "@/app/app/informes/amortizaciones/actions";
import { Alert } from "./ui/Alert";

export interface AssetFormInvoice {
  id: string;
  label: string;
  date: string;
  baseCents: number;
  /** IVA soportado que NO se deduce (parte del coste del bien), en céntimos. */
  nonDeductibleVatCents: number;
  category: string | null;
}

export interface AssetFormInitial {
  id?: string;
  name: string;
  kind: AssetKind;
  inServiceDate: string;
  baseCents: number;
  nonDeductibleVatCents: number;
  units: number;
  businessUsePercent: number;
  isNew: boolean;
  freeDepreciation: boolean;
  doubleCoefficient: boolean;
  coefficientPercent: number | null;
  invoiceId: string | null;
}

const euros = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const pct = (n: number) => String(n).replace(".", ",");
const CHECK = "flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-linea bg-blanco px-4 py-2.5 hover:border-tinta-3 has-[:checked]:border-cuadra/50 has-[:checked]:bg-cuadra-claro/40 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cuadra";

const EMPTY: AssetFormInitial = { name: "", kind: "equipos_informaticos", inServiceDate: "", baseCents: 0, nonDeductibleVatCents: 0, units: 1, businessUsePercent: 100, isNew: true, freeDepreciation: true, doubleCoefficient: false, coefficientPercent: null, invoiceId: null };

/**
 * Alta y edición de un bien amortizable. Al vincular la factura de compra se rellenan la base, el IVA no deducible y la
 * fecha (que luego se pueden corregir: la puesta en funcionamiento puede ser distinta de la fecha de la factura).
 */
export function AssetForm({ invoices, initial }: { invoices: readonly AssetFormInvoice[]; initial?: AssetFormInitial }) {
  const start = initial ?? EMPTY;
  const [state, action, pending] = useActionState<AssetState, FormData>(saveAsset, { ok: false });
  const [invoiceId, setInvoiceId] = useState(start.invoiceId ?? "");
  const [base, setBase] = useState(start.baseCents ? euros(start.baseCents) : "");
  const [vat, setVat] = useState(start.baseCents ? euros(start.nonDeductibleVatCents) : "0,00");
  const [date, setDate] = useState(start.inServiceDate);
  const err = (k: keyof NonNullable<AssetState["errors"]>) => state.errors?.[k] && <p className="campo-error" id={`asset-${k}-error`}>{state.errors[k]}</p>;
  const aria = (k: keyof NonNullable<AssetState["errors"]>, help?: string) => ({ "aria-invalid": Boolean(state.errors?.[k]), "aria-describedby": [help, state.errors?.[k] ? `asset-${k}-error` : null].filter(Boolean).join(" ") || undefined });

  function pickInvoice(id: string) {
    setInvoiceId(id);
    const inv = invoices.find((i) => i.id === id);
    if (!inv) return;
    setBase(euros(inv.baseCents));
    setVat(euros(inv.nonDeductibleVatCents));
    if (!date) setDate(inv.date);
  }

  return (
    <form action={action} className="space-y-5" data-testid="asset-form" noValidate key={start.id ?? "nuevo"}>
      {start.id && <input type="hidden" name="id" value={start.id} />}
      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="asset-invoice" className="campo-etiqueta">Factura de compra <span className="campo-opcional">(opcional)</span></label>
          <select id="asset-invoice" name="invoice_id" className="campo" value={invoiceId} onChange={(e) => pickInvoice(e.target.value)} {...aria("invoice_id", "asset-invoice-help")}>
            <option value="">Sin factura vinculada</option>
            {invoices.map((i) => (
              <option key={i.id} value={i.id}>{i.label}</option>
            ))}
          </select>
          <p id="asset-invoice-help" className="campo-ayuda">Si la vinculas, esa factura deja de contar como gasto corriente en el 130 y en la renta: lo que deduces es la amortización. Su IVA no cambia.</p>
          {err("invoice_id")}
        </div>
        <div>
          <label htmlFor="asset-name" className="campo-etiqueta">Nombre del bien</label>
          <input id="asset-name" name="name" className="campo" defaultValue={start.name} maxLength={120} required placeholder="Portátil de trabajo" {...aria("name")} />
          {err("name")}
        </div>
        <div>
          <label htmlFor="asset-kind" className="campo-etiqueta">Tipo de bien</label>
          <select id="asset-kind" name="kind" className="campo" defaultValue={start.kind} {...aria("kind", "asset-kind-help")}>
            {ASSET_KINDS.map((k) => (
              <option key={k} value={k}>{ASSET_KIND_LABELS[k]}</option>
            ))}
          </select>
          <p id="asset-kind-help" className="campo-ayuda">Decide el coeficiente de la tabla. Los terrenos no se amortizan.</p>
          {err("kind")}
        </div>
        <div>
          <label htmlFor="asset-date" className="campo-etiqueta">Puesta en funcionamiento</label>
          <input id="asset-date" name="in_service_date" type="date" className="campo" min="2000-01-01" max="2100-12-31" value={date} onChange={(e) => setDate(e.target.value)} required {...aria("in_service_date", "asset-date-help")} />
          <p id="asset-date-help" className="campo-ayuda">El día que empiezas a usarlo para trabajar (no siempre es el de la factura). La amortización cuenta desde ese día, incluido.</p>
          {err("in_service_date")}
        </div>
        <div>
          <label htmlFor="asset-base" className="campo-etiqueta">Base imponible de la compra (€)</label>
          <input id="asset-base" name="base" inputMode="decimal" autoComplete="off" className="campo cifra-tab" value={base} onChange={(e) => setBase(e.target.value)} required placeholder="1.500,00" {...aria("base", "asset-base-help")} />
          <p id="asset-base-help" className="campo-ayuda">Sin IVA. Si son varias unidades, el total de la factura.</p>
          {err("base")}
        </div>
        <div>
          <label htmlFor="asset-vat" className="campo-etiqueta">IVA que no puedes deducir (€)</label>
          <input id="asset-vat" name="non_deductible_vat" inputMode="decimal" autoComplete="off" className="campo cifra-tab" value={vat} onChange={(e) => setVat(e.target.value)} {...aria("non_deductible_vat", "asset-vat-help")} />
          <p id="asset-vat-help" className="campo-ayuda">Suma al coste del bien. El IVA que sí deduces no entra. Sin IVA no deducible, 0,00.</p>
          {err("non_deductible_vat")}
        </div>
        <div>
          <label htmlFor="asset-units" className="campo-etiqueta">Unidades</label>
          <input id="asset-units" name="units" inputMode="numeric" className="campo sm:max-w-40" defaultValue={start.units} required {...aria("units", "asset-units-help")} />
          <p id="asset-units-help" className="campo-ayuda">Para saber si cada unidad cuesta 300 € o menos (libertad de amortización).</p>
          {err("units")}
        </div>
        <div>
          <label htmlFor="asset-use" className="campo-etiqueta">Uso en la actividad (%)</label>
          <input id="asset-use" name="business_use_percent" inputMode="decimal" className="campo sm:max-w-40" defaultValue={pct(start.businessUsePercent)} required {...aria("business_use_percent", "asset-use-help")} />
          <p id="asset-use-help" className="campo-ayuda">Parte del bien afecta a la actividad. Un turismo solo cuenta si lo usas exclusivamente para trabajar (art. 22.4 del Reglamento del IRPF), salvo excepciones: si no, pon 0.</p>
          {err("business_use_percent")}
        </div>
      </div>
      <fieldset className="space-y-2">
        <legend className="campo-etiqueta">Opciones</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={CHECK}>
            <input type="checkbox" name="is_new" defaultChecked={start.isNew} className="mt-0.5 size-5 shrink-0 accent-[var(--color-cuadra)]" />
            <span>Es un bien nuevo<span className="mt-0.5 block text-sm text-tinta-2">Condición de la libertad de amortización y del coeficiente ×2.</span></span>
          </label>
          <label className={CHECK}>
            <input type="checkbox" name="free_depreciation" defaultChecked={start.freeDepreciation} className="mt-0.5 size-5 shrink-0 accent-[var(--color-cuadra)]" />
            <span>Aplicar la libertad de amortización si puedo<span className="mt-0.5 block text-sm text-tinta-2">Bienes materiales nuevos de 300 € o menos por unidad, hasta 25.000 € al año (art. 12.3.e LIS).</span></span>
          </label>
          <label className={CHECK}>
            <input type="checkbox" name="double_coefficient" defaultChecked={start.doubleCoefficient} className="mt-0.5 size-5 shrink-0 accent-[var(--color-cuadra)]" />
            <span>Coeficiente ×2 (empresa de reducida dimensión)<span className="mt-0.5 block text-sm text-tinta-2">Solo bienes nuevos y si tu cifra de negocios cumple los requisitos de los arts. 101 y 103 de la Ley del IS. Lo confirmas tú.</span></span>
          </label>
        </div>
        {err("double_coefficient")}
      </fieldset>
      <div>
        <label htmlFor="asset-coef" className="campo-etiqueta">Coeficiente anual elegido (%) <span className="campo-opcional">(opcional)</span></label>
        <input id="asset-coef" name="coefficient_percent" inputMode="decimal" className="campo sm:max-w-40" defaultValue={start.coefficientPercent !== null ? pct(start.coefficientPercent) : ""} {...aria("coefficient_percent", "asset-coef-help")} />
        <p id="asset-coef-help" className="campo-ayuda">Sin indicar, se usa el máximo de la tabla. Puedes elegir uno menor.</p>
        {err("coefficient_percent")}
      </div>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primario" disabled={pending} aria-busy={pending}>{pending ? "Guardando…" : start.id ? "Guardar cambios" : "Añadir bien"}</button>
        <p className="text-sm text-tinta-3">Solo lo ves tú. El cuadro se recalcula con cada cambio.</p>
      </div>
    </form>
  );
}
