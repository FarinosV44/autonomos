"use client";

import { useActionState } from "react";
import { saveProfile, type ActionState } from "@/app/app/actions";
import type { ProfileRow } from "@/server/account";
import { Alert } from "./ui/Alert";
import { PremiumSelect } from "./ui/PremiumSelect";

const ENTITY = [
  { value: "autonomo", label: "Soy autónomo" },
  { value: "sociedad", label: "Tengo una sociedad" },
  { value: "particular", label: "Todavía no he empezado" },
];
const REGION = [
  { value: "madrid", label: "Comunidad de Madrid" },
  { value: "cataluna", label: "Cataluña" },
  { value: "valencia", label: "Comunitat Valenciana" },
  { value: "andalucia", label: "Andalucía" },
  { value: "otra", label: "Otra comunidad" },
];
const REGIME = [
  { value: "directa", label: "Estimación directa" },
  { value: "exento_130", label: "Más del 70 % de mis ingresos llevan retención" },
  { value: "modulos", label: "Módulos" },
];

export function ProfileForm({ profile, submitLabel }: { profile: Partial<ProfileRow> & { activity_description?: string | null }; submitLabel: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveProfile, { ok: false });
  return (
    <form action={action} className="max-w-3xl space-y-8">
      <div className="grid gap-x-5 gap-y-5 sm:grid-cols-2">
        <div>
          <label htmlFor="full_name" className="campo-etiqueta">Nombre</label>
          <input id="full_name" name="full_name" className="campo" defaultValue={profile.full_name ?? ""} autoComplete="name" maxLength={120} />
        </div>
        <div>
          <label htmlFor="activity_description" className="campo-etiqueta">¿A qué te dedicas? <span className="campo-opcional">(opcional)</span></label>
          <input id="activity_description" name="activity_description" className="campo" defaultValue={profile.activity_description ?? ""} placeholder="Diseño gráfico, desarrollo web, fontanería…" maxLength={160} />
        </div>
        <PremiumSelect name="entity_type" label="¿Cómo trabajas?" options={ENTITY} defaultValue={profile.entity_type ?? "autonomo"} />
        <PremiumSelect name="region" label="Comunidad autónoma donde vives" options={REGION} defaultValue={profile.region ?? "madrid"} hint="Cambia el IRPF que pagas." />
        <PremiumSelect name="irpf_regime" label="¿Cómo tributas en el IRPF?" options={REGIME} defaultValue={profile.irpf_regime ?? "directa"} hint="Si no lo sabes, es casi seguro la estimación directa." className="sm:col-span-2" />
        <div>
          <label htmlFor="birth_year" className="campo-etiqueta">Año de nacimiento <span className="campo-opcional">(opcional)</span></label>
          <input id="birth_year" name="birth_year" inputMode="numeric" className="campo sm:max-w-40" defaultValue={profile.birth_year ?? ""} maxLength={4} />
        </div>
      </div>

      <fieldset>
        <legend className="mb-3 text-lg font-[700]">Seguridad Social</legend>
        <div className="grid gap-x-5 gap-y-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="reta_base_monthly" className="campo-etiqueta">Base de cotización de autónomos <span className="campo-opcional">(opcional, €/mes)</span></label>
            <input id="reta_base_monthly" name="reta_base_monthly" inputMode="decimal" className="campo cifra-tab sm:max-w-48" defaultValue={profile.reta_base_monthly != null ? String(profile.reta_base_monthly).replace(".", ",") : ""} aria-describedby="reta-base-help" />
            <p id="reta-base-help" className="campo-ayuda">La base que elegiste en el RETA; la ves en Import@ss. Con ella te avisamos si tus rendimientos apuntan a una regularización de la cuota.</p>
          </div>
          <div>
            <label htmlFor="activity_start_date" className="campo-etiqueta">Inicio de la actividad <span className="campo-opcional">(opcional)</span></label>
            <input id="activity_start_date" name="activity_start_date" type="date" className="campo" defaultValue={profile.activity_start_date ?? ""} aria-describedby="start-help" />
            <p id="start-help" className="campo-ayuda">Si empezaste este año, proyectamos tus rendimientos solo desde ese mes.</p>
          </div>
          <div>
            <label htmlFor="flat_rate_until" className="campo-etiqueta">Tarifa plana hasta <span className="campo-opcional">(opcional)</span></label>
            <input id="flat_rate_until" name="flat_rate_until" type="date" className="campo" defaultValue={profile.flat_rate_until ?? ""} aria-describedby="flat-help" />
            <p id="flat-help" className="campo-ayuda">Mientras dure la tarifa plana, la cuota no se regulariza.</p>
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-3 text-lg font-[700]">Marca lo que te aplique</legend>
        <div className="grid gap-2">
          {[
            ["has_employees", "Tengo trabajadores o pago a profesionales con retención", profile.has_employees],
            ["rents_premises", "Alquilo un local u oficina", profile.rents_premises],
            ["intra_eu", "Trabajo con empresas de otros países de la UE", profile.intra_eu],
          ].map(([name, label, checked]) => (
            <label key={name as string} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-linea bg-blanco px-4 py-2.5 hover:border-tinta-3 has-[:checked]:border-cuadra/50 has-[:checked]:bg-cuadra-claro/40">
              <input type="checkbox" name={name as string} defaultChecked={Boolean(checked)} className="size-5 shrink-0 accent-[var(--color-cuadra)]" />
              <span>{label as string}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <button className="btn btn-primario w-full sm:w-auto" disabled={pending} aria-busy={pending}>{pending ? "Guardando…" : submitLabel}</button>
    </form>
  );
}
