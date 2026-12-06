"use client";

import { useRef, useState, useTransition } from "react";
import { sendAdvisoryRequest } from "@/app/(public)/con-asesor/actions";
import { leadEvent, pushConversion } from "@/lib/consent/conversion-events";
import { CheckField, FormAlert, FormSuccess, SelectField, SubmitButton, TextField } from "@/components/ui/Form";
import { getPlan } from "@/content/pricing";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { formatEur } from "@/lib/format";
import { EMPTY_DRAFT, LIMITS, serviceOptions, tierOptions, validateAdvisory, type AdvisoryDraft, type AdvisoryErrors } from "@/lib/advisory-request";

const ORDER: Array<keyof AdvisoryDraft> = ["tier", "service", "name", "email", "phone", "taxId", "message", "consent"];

/**
 * Solicitud del servicio profesional. Valida en el navegador con las mismas reglas que el servidor y envía con una
 * acción de servidor. No cobra nada: después llega la hoja de encargo y, con ella, el enlace de pago.
 */
export function AdvisoryRequestForm({ initialTier = "", initialService = "" }: { initialTier?: string; initialService?: string }) {
  const tiers = tierOptions();
  const services = serviceOptions();
  const [draft, setDraft] = useState<AdvisoryDraft>({
    ...EMPTY_DRAFT,
    tier: tiers.some((t) => t.value === initialTier) ? initialTier : "",
    service: services.some((s) => s.value === initialService) ? initialService : "",
  });
  const [errors, setErrors] = useState<AdvisoryErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();
  const trap = useRef<HTMLInputElement | null>(null);
  const refs = useRef<Partial<Record<keyof AdvisoryDraft, HTMLElement | null>>>({});
  const reg = (k: keyof AdvisoryDraft) => (el: HTMLElement | null) => {
    refs.current[k] = el;
  };

  const set = <K extends keyof AdvisoryDraft>(k: K) => (v: AdvisoryDraft[K]) => {
    const next = { ...draft, [k]: v };
    setDraft(next);
    if (errors[k]) setErrors((e) => ({ ...e, [k]: validateAdvisory(next)[k] }));
  };
  const blur = (k: keyof AdvisoryDraft) => () => setErrors((e) => ({ ...e, [k]: validateAdvisory(draft)[k] }));

  function focusFirst(found: AdvisoryErrors) {
    const first = ORDER.find((k) => found[k]);
    if (!first) return;
    const el = refs.current[first] ?? document.querySelector<HTMLElement>(`[data-field="${first}"] select, [data-field="${first}"] input, [data-field="${first}"] textarea`);
    el?.focus();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFailure(null);
    const found = validateAdvisory(draft);
    setErrors(found);
    if (Object.keys(found).length) return focusFirst(found);
    startTransition(async () => {
      try {
        const website = trap.current?.value ?? "";
        const r = await sendAdvisoryRequest({ ...draft, website });
        if (r.ok) {
          setDone(true);
          // Sin evento si se rellenó el campo trampa (el servidor responde ok a los bots); un fallo de medición no afecta al envío.
          if (!website.trim()) {
            try {
              pushConversion(leadEvent(window.location.pathname, draft.service, draft.tier));
            } catch {}
          }
          return;
        }
        if (r.reason === "invalid") {
          setErrors(r.errors);
          return focusFirst(r.errors);
        }
        setFailure(r.message);
      } catch {
        setFailure(`No hemos podido enviar tu solicitud. Inténtalo de nuevo o escríbenos a ${PROFESSIONAL_PROVIDER.email}.`);
      }
    });
  }

  if (done) {
    return (
      <FormSuccess title="Solicitud enviada">
        <p>
          Te responderemos en {PROFESSIONAL_PROVIDER.responseTime} en el correo que nos has dado. Si encaja, te enviaremos la hoja de encargo. No se te ha cobrado nada.
        </p>
      </FormSuccess>
    );
  }

  const hasErrors = Object.values(errors).some(Boolean);
  const tierPrices = (getPlan("profesional").tiers ?? []).map((t) => t.monthly);
  return (
    <form noValidate onSubmit={submit} aria-label="Solicitar el servicio Con asesor" className="space-y-6">
      <fieldset className="space-y-5">
        <legend className="mb-1 text-sm font-bold uppercase tracking-[0.12em] text-tinta-2">Qué necesitas</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <div data-field="tier">
            <SelectField label="Nivel del plan Con asesor" value={draft.tier} onChange={set("tier")} onBlur={blur("tier")} options={tiers} error={errors.tier} hint="Precios sin IVA. Lo confirmamos contigo antes del encargo." />
          </div>
          <div data-field="service">
            <SelectField label="Servicio" value={draft.service} onChange={set("service")} onBlur={blur("service")} options={services} error={errors.service} hint="El plan mensual o un servicio puntual con presupuesto cerrado." />
          </div>
        </div>
      </fieldset>
      <fieldset className="space-y-5">
        <legend className="mb-1 text-sm font-bold uppercase tracking-[0.12em] text-tinta-2">Tus datos</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Nombre y apellidos" name="name" autoComplete="name" maxLength={LIMITS.name} value={draft.name} onChange={set("name")} onBlur={blur("name")} error={errors.name} inputRef={reg("name")} />
          <TextField label="Correo electrónico" name="email" type="email" autoComplete="email" inputMode="email" maxLength={LIMITS.email} value={draft.email} onChange={set("email")} onBlur={blur("email")} error={errors.email} inputRef={reg("email")} hint="Te responderemos aquí." />
          <TextField label="Teléfono" name="phone" type="tel" autoComplete="tel" inputMode="tel" required={false} optional maxLength={LIMITS.phone} value={draft.phone} onChange={set("phone")} onBlur={blur("phone")} error={errors.phone} inputRef={reg("phone")} hint="Si prefieres que te llamemos." />
          <TextField label="NIF" name="taxId" required={false} optional maxLength={LIMITS.taxId} value={draft.taxId} onChange={set("taxId")} onBlur={blur("taxId")} error={errors.taxId} inputRef={reg("taxId")} hint="Nos ayuda a preparar la hoja de encargo." />
        </div>
        <TextField
          label="Cuéntanos tu caso"
          name="message"
          multiline
          rows={6}
          maxLength={LIMITS.message}
          value={draft.message}
          onChange={set("message")}
          onBlur={blur("message")}
          error={errors.message}
          inputRef={reg("message")}
          hint={
            <>
              Tu actividad, qué presentas hoy y qué quieres delegar. No incluyas tu certificado digital, tu Cl@ve ni contraseñas.{" "}
              <span className="cifra">
                {draft.message.length}/{LIMITS.message}
              </span>
            </>
          }
        />
        {/* Campo trampa para robots: oculto a la vista y a los lectores de pantalla, fuera del orden de tabulación. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            No rellenes este campo
            <input ref={trap} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
          </label>
        </div>
      </fieldset>
      <div className="rounded-lg border border-linea bg-papel p-4 text-sm text-tinta-2" id="info-privacidad">
        <p className="font-semibold text-tinta">Información sobre protección de datos</p>
        <p className="mt-1">
          Responsable: {PROFESSIONAL_PROVIDER.legalName} ({PROFESSIONAL_PROVIDER.name}), NIF {PROFESSIONAL_PROVIDER.taxId}. Usa estos datos solo para estudiar tu solicitud, responderte y preparar la hoja de encargo; no se ceden a otras empresas. Si no hay encargo, se borran 12 meses después del cierre o de la última gestión. Puedes ejercer tus derechos escribiendo a {PROFESSIONAL_PROVIDER.email}. Más detalle en la{" "}
          <a href="/legal/privacidad/#solicitudes" className="font-semibold text-cuadra underline underline-offset-4">
            política de privacidad
          </a>
          .
        </p>
      </div>
      <div data-field="consent">
        <CheckField
          label={<>He leído la información sobre protección de datos y acepto que {PROFESSIONAL_PROVIDER.name} trate mis datos para atender esta solicitud.</>}
          checked={draft.consent}
          onChange={set("consent")}
          error={errors.consent}
          inputRef={reg("consent")}
        />
      </div>
      {hasErrors && <FormAlert>Revisa los campos marcados antes de enviar.</FormAlert>}
      {failure && <FormAlert>{failure}</FormAlert>}
      <SubmitButton loading={pending} loadingLabel="Enviando…">
        Enviar solicitud
      </SubmitButton>
      <p className="text-sm text-tinta-2">Enviar la solicitud no te compromete a nada ni tiene coste.</p>
      <ul data-testid="advisory-facts" className="space-y-1 rounded-lg bg-cuadra-claro p-3 text-sm text-tinta-2">
        <li>
          Plan Con asesor: de <span className="cifra font-semibold text-tinta">{formatEur(Math.min(...tierPrices))}</span> a <span className="cifra font-semibold text-tinta">{formatEur(Math.max(...tierPrices))}</span> al mes + IVA según el nivel.
        </li>
        <li>Sin permanencia. Los servicios puntuales, con presupuesto cerrado antes de empezar.</li>
        <li>Te respondemos en {PROFESSIONAL_PROVIDER.responseTime}.</li>
      </ul>
    </form>
  );
}
