"use client";

import { useActionState } from "react";
import { saveProfile, type ActionState } from "@/app/app/actions";
import type { ProfileRow } from "@/server/account";

export function ProfileForm({ profile, submitLabel }: { profile: Partial<ProfileRow> & { activity_description?: string | null }; submitLabel: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveProfile, { ok: false });
  return (
    <form action={action} className="max-w-xl space-y-5">
      <div>
        <label htmlFor="full_name" className="mb-1 block font-medium">Nombre</label>
        <input id="full_name" name="full_name" className="campo" defaultValue={profile.full_name ?? ""} autoComplete="name" />
      </div>
      <div>
        <label htmlFor="entity_type" className="mb-1 block font-medium">¿Cómo trabajas?</label>
        <select id="entity_type" name="entity_type" className="campo" defaultValue={profile.entity_type ?? "autonomo"}>
          <option value="autonomo">Soy autónomo</option>
          <option value="sociedad">Tengo una sociedad</option>
          <option value="particular">Todavía no he empezado</option>
        </select>
      </div>
      <div>
        <label htmlFor="region" className="mb-1 block font-medium">Comunidad autónoma donde vives</label>
        <select id="region" name="region" className="campo" defaultValue={profile.region ?? "madrid"}>
          <option value="madrid">Comunidad de Madrid</option>
          <option value="cataluna">Cataluña</option>
          <option value="valencia">Comunitat Valenciana</option>
          <option value="andalucia">Andalucía</option>
          <option value="otra">Otra</option>
        </select>
        <p className="mt-1 text-sm text-tinta-3">Cambia el IRPF que pagas.</p>
      </div>
      <div>
        <label htmlFor="activity_description" className="mb-1 block font-medium">¿A qué te dedicas?</label>
        <input id="activity_description" name="activity_description" className="campo" defaultValue={profile.activity_description ?? ""} placeholder="Diseño gráfico, desarrollo web, fontanería…" />
      </div>
      <div>
        <label htmlFor="irpf_regime" className="mb-1 block font-medium">¿Cómo tributas en el IRPF?</label>
        <select id="irpf_regime" name="irpf_regime" className="campo" defaultValue={profile.irpf_regime ?? "directa"}>
          <option value="directa">Estimación directa (lo normal si no sabes)</option>
          <option value="exento_130">Más del 70 % de mis ingresos llevan retención</option>
          <option value="modulos">Módulos</option>
        </select>
      </div>
      <div>
        <label htmlFor="birth_year" className="mb-1 block font-medium">Año de nacimiento <span className="font-normal text-tinta-3">(opcional)</span></label>
        <input id="birth_year" name="birth_year" inputMode="numeric" className="campo w-32" defaultValue={profile.birth_year ?? ""} />
      </div>
      <div>
        <label htmlFor="reta_base_monthly" className="mb-1 block font-medium">Base de cotización de autónomos <span className="font-normal text-tinta-3">(opcional, €/mes)</span></label>
        <input id="reta_base_monthly" name="reta_base_monthly" inputMode="decimal" className="campo w-40" defaultValue={profile.reta_base_monthly != null ? String(profile.reta_base_monthly).replace(".", ",") : ""} aria-describedby="reta-base-help" />
        <p id="reta-base-help" className="mt-1 text-sm text-tinta-3">La base que elegiste en el RETA (la ves en Import@ss). Con ella te avisamos si tus rendimientos apuntan a una regularización de la cuota.</p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="activity_start_date" className="mb-1 block font-medium">Inicio de la actividad <span className="font-normal text-tinta-3">(opcional)</span></label>
          <input id="activity_start_date" name="activity_start_date" type="date" className="campo" defaultValue={profile.activity_start_date ?? ""} aria-describedby="start-help" />
          <p id="start-help" className="mt-1 text-sm text-tinta-3">Si empezaste este año, proyectamos tus rendimientos solo desde ese mes.</p>
        </div>
        <div>
          <label htmlFor="flat_rate_until" className="mb-1 block font-medium">Tarifa plana hasta <span className="font-normal text-tinta-3">(opcional)</span></label>
          <input id="flat_rate_until" name="flat_rate_until" type="date" className="campo" defaultValue={profile.flat_rate_until ?? ""} aria-describedby="flat-help" />
          <p id="flat-help" className="mt-1 text-sm text-tinta-3">Con la tarifa plana vigente no se regulariza la cuota.</p>
        </div>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 font-medium">Marca lo que aplique</legend>
        {[
          ["has_employees", "Tengo trabajadores o pago a profesionales con retención", profile.has_employees],
          ["rents_premises", "Alquilo un local u oficina", profile.rents_premises],
          ["intra_eu", "Trabajo con empresas de otros países de la UE", profile.intra_eu],
        ].map(([name, label, checked]) => (
          <label key={name as string} className="flex items-start gap-3">
            <input type="checkbox" name={name as string} defaultChecked={Boolean(checked)} className="mt-1 size-5 accent-[var(--color-cuadra)]" />
            <span>{label as string}</span>
          </label>
        ))}
      </fieldset>
      {state.message && <p role="status" className={state.ok ? "text-cuadra" : "text-aviso"}>{state.message}</p>}
      <button className="btn btn-primario" disabled={pending}>{pending ? "Guardando…" : submitLabel}</button>
    </form>
  );
}
