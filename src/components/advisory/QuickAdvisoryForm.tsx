"use client";

import { useRef, useState, useTransition } from "react";
import { sendAdvisoryRequest } from "@/app/(public)/con-asesor/actions";
import { CheckField, FormAlert, FormSuccess, SelectField, SubmitButton, TextField } from "@/components/ui/Form";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { ADVISORY_CONSENT_LABEL, AdvisoryPrivacyText } from "@/components/advisory/AdvisoryPrivacy";
import { EMPTY_DRAFT, LIMITS, serviceOptions, validateAdvisory, type AdvisoryDraft, type AdvisoryErrors } from "@/lib/advisory-request";
import { leadEvent, pushConversion } from "@/lib/consent/conversion-events";

/** Campos que se ven en la versión corta (el nivel va fijo a «Aún no lo sé» y el NIF no se pide). */
const ORDER: Array<keyof AdvisoryDraft> = ["service", "name", "email", "phone", "message", "consent"];

/**
 * Formulario corto de captación para la cabecera de la portada (como el presupuesto rápido de European Commerce
 * Compliance, pero con nuestros datos y nuestra tabla): misma acción, misma validación, mismos límites por IP y correo,
 * campo trampa, evento `generate_lead` y texto de privacidad y consentimiento (AdvisoryPrivacy) que /con-asesor/. El nivel del plan se envía como «sin_decidir»: lo orientamos
 * en la primera consulta. Los campos no llevan `name`: si se envía antes de hidratar, el GET nativo no pone datos personales en la URL.
 */
export function QuickAdvisoryForm() {
  const services = serviceOptions();
  const [draft, setDraft] = useState<AdvisoryDraft>({ ...EMPTY_DRAFT, tier: "sin_decidir", service: "" });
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
    const el = refs.current[first] ?? document.querySelector<HTMLElement>(`[data-quick-field="${first}"] select, [data-quick-field="${first}"] input, [data-quick-field="${first}"] textarea`);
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
      <div data-testid="quick-advisory-done">
        <FormSuccess title="Recibido. Te escribimos pronto">
          <p>Te responderemos en {PROFESSIONAL_PROVIDER.responseTime} en el correo que nos has dado para concertar la primera consulta. No se te ha cobrado nada.</p>
        </FormSuccess>
      </div>
    );
  }

  const hasErrors = Object.values(errors).some(Boolean);
  return (
    <form noValidate onSubmit={submit} aria-labelledby="quick-advisory-title" data-testid="quick-advisory" className="space-y-4">
      <div>
        <p id="quick-advisory-title" className="text-xl font-[750] leading-tight text-tinta">
          ¿Hablamos de tu caso?
        </p>
        <p className="mt-1 text-sm text-tinta-2">
          {PROFESSIONAL_PROVIDER.freeConsultation.short}. Te respondemos en {PROFESSIONAL_PROVIDER.responseTime}.
        </p>
      </div>
      <div data-quick-field="service">
        <SelectField label="Qué necesitas" value={draft.service} onChange={set("service")} onBlur={blur("service")} options={services} error={errors.service} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <TextField label="Nombre" autoComplete="name" maxLength={LIMITS.name} value={draft.name} onChange={set("name")} onBlur={blur("name")} error={errors.name} inputRef={reg("name")} />
        <TextField label="Teléfono" type="tel" autoComplete="tel" inputMode="tel" required={false} optional maxLength={LIMITS.phone} value={draft.phone} onChange={set("phone")} onBlur={blur("phone")} error={errors.phone} inputRef={reg("phone")} />
      </div>
      <TextField label="Correo electrónico" type="email" autoComplete="email" inputMode="email" maxLength={LIMITS.email} value={draft.email} onChange={set("email")} onBlur={blur("email")} error={errors.email} inputRef={reg("email")} />
      <TextField
        label="Tu caso en una frase"
        multiline
        rows={2}
        maxLength={LIMITS.message}
        value={draft.message}
        onChange={set("message")}
        onBlur={blur("message")}
        error={errors.message}
        inputRef={reg("message")}
        hint="Mínimo 15 caracteres. Ej.: «Soy diseñador y quiero que me llevéis los trimestrales». Sin contraseñas."
      />
      {/* Campo trampa para robots: oculto a la vista y a los lectores de pantalla, fuera del orden de tabulación. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          No rellenes este campo
          <input ref={trap} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      <details className="rounded-md border border-linea bg-papel px-3 py-2 text-xs text-tinta-2">
        <summary className="cursor-pointer font-semibold text-tinta">Información sobre protección de datos</summary>
        <p className="mt-1.5">
          <AdvisoryPrivacyText />
        </p>
      </details>
      <div data-quick-field="consent">
        <CheckField
          label={ADVISORY_CONSENT_LABEL}
          checked={draft.consent}
          onChange={set("consent")}
          error={errors.consent}
          inputRef={reg("consent")}
        />
      </div>
      {hasErrors && <FormAlert>Revisa los campos marcados antes de enviar.</FormAlert>}
      {failure && <FormAlert>{failure}</FormAlert>}
      <SubmitButton loading={pending} loadingLabel="Enviando…">
        Pedir mi consulta gratis
      </SubmitButton>
      <p className="text-xs text-tinta-2">Sin compromiso y sin coste. ¿Prefieres contarlo con calma? Usa el <a href="/con-asesor/#solicitud" className="font-semibold text-cuadra underline underline-offset-4">formulario completo</a>.</p>
    </form>
  );
}
