"use client";

import { useEffect, useRef, useState } from "react";
import { AppLink } from "@/components/app/ui/AppLink";

/**
 * «Cancelar suscripción» (flujo de baja, patrón de DECA): una acción discreta y siempre disponible, nunca el botón principal de la
 * página. Abre un flujo corto: motivo (obligatorio), comentario opcional y, según el motivo, las alternativas que encajan
 * (un plan menor, ayuda) junto al único botón que cancela, con la fecha exacta hasta la que sigue activo. Siempre cancela al FINAL
 * del periodo pagado. «Mantener mi plan» cierra el flujo en cualquier paso. Sin segunda confirmación ni bucles.
 */
export interface CancelReasonOption {
  value: string;
  label: string;
}

export function CancelSubscriptionFlow({
  action,
  reasons,
  periodEnd,
  hasLowerPlan,
}: {
  action: (form: FormData) => void | Promise<void>;
  reasons: CancelReasonOption[];
  /** Fecha (ya formateada) hasta la que sigue activo el plan. */
  periodEnd: string | null;
  hasLowerPlan: boolean;
}) {
  const [step, setStep] = useState<"closed" | "reason" | "confirm">("closed");
  const [reason, setReason] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [needReason, setNeedReason] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (step !== "closed") heading.current?.focus();
  }, [step]);

  function keep() {
    setStep("closed");
    setReason(null);
    setComment("");
    setNeedReason(false);
    // El foco vuelve al botón que abrió el flujo.
    requestAnimationFrame(() => opener.current?.focus());
  }

  if (step === "closed") {
    return (
      <button ref={opener} type="button" onClick={() => setStep("reason")} data-testid="cancel-subscription-open" className="min-h-11 text-sm font-medium text-tinta-2 underline underline-offset-4 hover:text-tinta">
        Cancelar suscripción
      </button>
    );
  }

  const showDowngrade = hasLowerPlan && (reason === "too_expensive" || reason === "low_volume" || reason === "temporary");
  const showSupport = reason === "technical" || reason === "missing_feature";

  return (
    <section aria-labelledby="cancel-flow-title" className="max-w-2xl rounded-xl border border-linea bg-blanco p-5" data-testid="cancel-subscription-flow">
      <h3 id="cancel-flow-title" ref={heading} tabIndex={-1} className="text-lg font-[700] outline-none">
        Cancelar suscripción
      </h3>

      {step === "reason" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason) {
              setNeedReason(true);
              return;
            }
            setStep("confirm");
          }}
          className="mt-3"
        >
          <fieldset>
            <legend className="font-medium">Cuéntanos por qué te vas (así mejoramos)</legend>
            <div className="mt-2 grid gap-1">
              {reasons.map((r) => (
                <label key={r.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-papel">
                  <input
                    type="radio"
                    name="cancel-reason"
                    value={r.value}
                    checked={reason === r.value}
                    onChange={() => {
                      setReason(r.value);
                      setNeedReason(false);
                    }}
                    aria-describedby={needReason ? "cancel-reason-required" : undefined}
                    data-testid={`cancel-reason-${r.value}`}
                    className="size-5 accent-[var(--color-cuadra)]"
                  />
                  {r.label}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="mt-3 block">
            <span className="font-medium">Algo más que quieras contarnos (opcional)</span>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} rows={3} data-testid="cancel-comment" className="campo mt-1 w-full" />
          </label>
          {needReason && (
            <p id="cancel-reason-required" role="alert" className="mt-2 text-aviso" data-testid="cancel-reason-required">
              Elige un motivo para continuar.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="submit" data-testid="cancel-flow-next" className="btn btn-secundario">
              Continuar
            </button>
            <button type="button" onClick={keep} data-testid="cancel-flow-keep" className="btn btn-primario">
              Mantener mi plan
            </button>
          </div>
        </form>
      )}

      {step === "confirm" && (
        <form action={action} className="mt-3">
          <input type="hidden" name="reason" value={reason ?? ""} />
          <input type="hidden" name="comment" value={comment} />
          <p className="rounded-lg border border-hacienda/40 bg-hacienda-claro p-3 text-[0.95rem]" data-testid="cancel-flow-warning">
            <strong className="block">Al cancelar pierdes las funciones de pago</strong>
            Se cancela al final del periodo que ya has pagado: no hay devolución parcial ni más cobros. Tus datos se conservan y vuelves al plan gratuito, con sus límites.
          </p>
          {(showDowngrade || showSupport || reason === "temporary") && (
            <div className="mt-3 space-y-2" data-testid="cancel-alternatives">
              <p className="font-medium">Antes de irte, quizá te encaje esto</p>
              {showDowngrade && (
                <p>
                  <AppLink href="#planes" onClick={keep} data-testid="cancel-alt-downgrade" className="font-semibold text-cuadra underline underline-offset-4">
                    Pasar a un plan más barato
                  </AppLink>
                  <span className="block text-tinta-2">Cambias de plan y conservas tus datos, con menos funciones y menos coste.</span>
                </p>
              )}
              {showSupport && (
                <p>
                  <AppLink href="/contacto/" data-testid="cancel-alt-support" className="font-semibold text-cuadra underline underline-offset-4">
                    Cuéntanoslo y lo miramos
                  </AppLink>
                  <span className="block text-tinta-2">Si es un fallo o te falta algo concreto, preferimos arreglarlo contigo.</span>
                </p>
              )}
              {reason === "temporary" && <p className="text-tinta-2">Si vuelves, tu cuenta y tus datos seguirán aquí: podrás contratar de nuevo cuando quieras.</p>}
            </div>
          )}
          {periodEnd && (
            <p className="mt-3 font-medium" data-testid="cancel-access-until">
              Tu plan sigue activo hasta el {periodEnd}.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="submit" data-testid="cancel-flow-confirm" className="btn btn-secundario border-aviso text-aviso">
              Cancelar al final del periodo
            </button>
            <button type="button" onClick={() => setStep("reason")} data-testid="cancel-flow-back" className="min-h-11 px-3 font-medium underline underline-offset-4">
              Atrás
            </button>
            <button type="button" onClick={keep} data-testid="cancel-flow-keep-2" className="btn btn-primario">
              Mantener mi plan
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
