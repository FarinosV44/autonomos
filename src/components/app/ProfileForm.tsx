"use client";

import { useActionState } from "react";
import { saveProfile, type ActionState } from "@/app/app/actions";
import { IAE_EPIGRAFES, IAE_SOURCE_NOTE, epigrafeLabel } from "@/content/iae-epigrafes";
import type { ProfileRow } from "@/server/account";
import { Alert } from "./ui/Alert";
import { AppLink } from "./ui/AppLink";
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
const ESTIMATION = [
  { value: "directa_simplificada", label: "Estimación directa simplificada", description: "La habitual: la mayoría de autónomos." },
  { value: "directa_normal", label: "Estimación directa normal", description: "Contabilidad completa; obligatoria si facturas más de 600.000 €." },
  { value: "modulos", label: "Estimación objetiva (módulos)", description: "Solo actividades y límites concretos; presentas el 131." },
];
const VAT = [
  { value: "general", label: "Régimen general", description: "Repercutes IVA y deduces el de tus gastos." },
  { value: "criterio_caja", label: "Criterio de caja", description: "El IVA se devenga cuando cobras y pagas." },
  { value: "recargo_equivalencia", label: "Recargo de equivalencia", description: "Comerciantes minoristas." },
  { value: "exento", label: "Actividad exenta de IVA", description: "Sanitarios, docentes y otras exenciones del art. 20 LIVA." },
];
const IAE = [{ value: "", label: "Prefiero no indicarlo" }, ...IAE_EPIGRAFES.map((x) => ({ value: x.value, label: epigrafeLabel(x), description: x.section === 2 ? "Actividad profesional" : "Actividad empresarial" }))];

const CHECK = "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-linea bg-blanco px-4 py-2.5 hover:border-tinta-3 has-[:checked]:border-cuadra/50 has-[:checked]:bg-cuadra-claro/40 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cuadra";

function Check({ name, label, hint, checked }: { name: string; label: string; hint?: string; checked: boolean }) {
  return (
    <label className={CHECK}>
      <input type="checkbox" name={name} defaultChecked={checked} className="size-5 shrink-0 accent-[var(--color-cuadra)]" />
      <span>
        {label}
        {hint && <span className="mt-0.5 block text-sm text-tinta-2">{hint}</span>}
      </span>
    </label>
  );
}

/**
 * Formulario de «Tu año fiscal»: sirve para la bienvenida y para Ajustes. Los datos se guardan en `profiles`;
 * qué modelos te tocan lo decide el motor (`obligationsForProfile`), no este formulario. Con `showYear` (bienvenida),
 * al guardar se pasa a la pantalla «Tu año fiscal».
 */
export function ProfileForm({ profile, submitLabel, showYear = false }: { profile: Partial<ProfileRow> & { activity_description?: string | null }; submitLabel: string; showYear?: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveProfile, { ok: false });
  const estimation = profile.estimation_mode ?? (profile.irpf_regime === "modulos" ? "modulos" : "directa_simplificada");
  return (
    <form action={action} className="max-w-3xl space-y-8">
      {showYear && <input type="hidden" name="then" value="ano-fiscal" />}

      <fieldset>
        <legend className="mb-3 text-lg font-[700]">Sobre ti</legend>
        <div className="grid gap-x-5 gap-y-5 sm:grid-cols-2">
          <div>
            <label htmlFor="full_name" className="campo-etiqueta">Nombre</label>
            <input id="full_name" name="full_name" className="campo" defaultValue={profile.full_name ?? ""} autoComplete="name" maxLength={120} />
          </div>
          <PremiumSelect name="entity_type" label="¿Cómo trabajas?" options={ENTITY} defaultValue={profile.entity_type ?? "autonomo"} />
          <PremiumSelect name="region" label="Comunidad autónoma donde vives" options={REGION} defaultValue={profile.region ?? "madrid"} hint="Cambia el IRPF que pagas." />
          <div>
            <label htmlFor="birth_year" className="campo-etiqueta">Año de nacimiento <span className="campo-opcional">(opcional)</span></label>
            <input id="birth_year" name="birth_year" inputMode="numeric" className="campo sm:max-w-40" defaultValue={profile.birth_year ?? ""} maxLength={4} />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-3 text-lg font-[700]">Tu actividad</legend>
        <div className="grid gap-x-5 gap-y-5 sm:grid-cols-2">
          <div>
            <label htmlFor="activity_description" className="campo-etiqueta">¿A qué te dedicas? <span className="campo-opcional">(opcional)</span></label>
            <input id="activity_description" name="activity_description" className="campo" defaultValue={profile.activity_description ?? ""} placeholder="Diseño gráfico, desarrollo web, fontanería…" maxLength={160} />
          </div>
          <div>
            <label htmlFor="activity_start_date" className="campo-etiqueta">Fecha de alta <span className="campo-opcional">(opcional)</span></label>
            <input id="activity_start_date" name="activity_start_date" type="date" className="campo" defaultValue={profile.activity_start_date ?? ""} aria-describedby="start-help" />
            <p id="start-help" className="campo-ayuda">Decide si te corresponde la retención del 7 % y proyecta tus rendimientos desde ese mes.</p>
          </div>
          <div className="sm:col-span-2">
            <PremiumSelect
              name="iae_code"
              label="Epígrafe del IAE (lista orientativa)"
              options={IAE}
              defaultValue={profile.iae_code ?? ""}
              searchPlaceholder="Busca por código o nombre…"
              hint={IAE_SOURCE_NOTE}
            />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-3 text-lg font-[700]">Cómo facturas y tributas</legend>
        <div className="grid gap-x-5 gap-y-5 sm:grid-cols-2">
          <PremiumSelect name="vat_regime" label="Régimen de IVA" options={VAT} defaultValue={profile.vat_regime ?? "general"} hint="Si no lo sabes, es casi seguro el régimen general." />
          <PremiumSelect name="estimation_mode" label="Método de estimación del IRPF" options={ESTIMATION} defaultValue={estimation} hint="Si no lo sabes, es casi seguro la directa simplificada." />
        </div>
        <div className="mt-5 grid gap-2">
          <Check name="bills_companies" label="Facturo a empresas o a otros profesionales (no solo a particulares)" hint="Si eres profesional, te retienen el 7 % (primeros tres ejercicios) o el 15 % en cada factura." checked={Boolean(profile.bills_companies)} />
          <Check name="retained_over_70" label="Al menos el 70 % de mis ingresos del año pasado llevaron retención" hint="Entonces no presentas el modelo 130. Solo vale para actividades profesionales (elige tu epígrafe), si facturas a empresas y no estás en módulos." checked={profile.irpf_regime === "exento_130"} />
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-3 text-lg font-[700]">Marca lo que te aplique</legend>
        <div className="grid gap-2">
          <Check name="has_employees" label="Tengo trabajadores o pago a profesionales con retención" hint="Te toca el modelo 111 y el resumen 190." checked={Boolean(profile.has_employees)} />
          <Check name="rents_premises" label="Alquilo un local u oficina" hint="Te toca el modelo 115 y el resumen 180." checked={Boolean(profile.rents_premises)} />
          <Check name="intra_eu" label="Trabajo con empresas de otros países de la UE" hint="Te puede tocar el modelo 349." checked={Boolean(profile.intra_eu)} />
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-3 text-lg font-[700]">Seguridad Social</legend>
        <div className="grid gap-x-5 gap-y-5 sm:grid-cols-2">
          <div>
            <label htmlFor="expected_net_monthly" className="campo-etiqueta">Rendimiento neto mensual previsto <span className="campo-opcional">(opcional, €/mes)</span></label>
            <input id="expected_net_monthly" name="expected_net_monthly" inputMode="decimal" className="campo cifra-tab sm:max-w-48" defaultValue={profile.expected_net_monthly != null ? String(profile.expected_net_monthly).replace(".", ",") : ""} aria-describedby="exp-help" />
            <p id="exp-help" className="campo-ayuda">Lo que esperas ganar al mes después de gastos y antes de la cuota de autónomos. Con él te sugerimos la base de cotización.</p>
          </div>
          <div>
            <label htmlFor="reta_base_monthly" className="campo-etiqueta">Base de cotización actual <span className="campo-opcional">(opcional, €/mes)</span></label>
            <input id="reta_base_monthly" name="reta_base_monthly" inputMode="decimal" className="campo cifra-tab sm:max-w-48" defaultValue={profile.reta_base_monthly != null ? String(profile.reta_base_monthly).replace(".", ",") : ""} aria-describedby="reta-base-help" />
            <p id="reta-base-help" className="campo-ayuda">La que elegiste en el RETA; la ves en Import@ss. Con ella te avisamos si tus rendimientos apuntan a una regularización.</p>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="flat_rate_until" className="campo-etiqueta">Tarifa plana hasta <span className="campo-opcional">(opcional)</span></label>
            <input id="flat_rate_until" name="flat_rate_until" type="date" className="campo sm:max-w-56" defaultValue={profile.flat_rate_until ?? ""} aria-describedby="flat-help" />
            <p id="flat-help" className="campo-ayuda">Si la tienes, indica cuándo termina: mientras dure, la cuota no se regulariza.</p>
          </div>
        </div>
      </fieldset>

      <div aria-live="polite">
        {state.message && (
          <Alert tone={state.ok ? "success" : "error"}>
            {state.message}
            {state.ok && (
              <>
                {" "}
                <AppLink href="/app/ano-fiscal/" className="font-semibold underline underline-offset-2">Ver tu año fiscal</AppLink>
              </>
            )}
          </Alert>
        )}
      </div>
      <button className="btn btn-primario w-full sm:w-auto" disabled={pending} aria-busy={pending}>{pending ? "Guardando…" : submitLabel}</button>
    </form>
  );
}
