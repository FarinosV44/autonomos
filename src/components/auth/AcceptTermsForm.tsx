"use client";

import { useActionState, useRef, useState } from "react";
import { acceptTerms, type AcceptState } from "@/app/(public)/aceptar-condiciones/actions";
import { signOut } from "@/app/app/actions";
import { DataProtectionNotice } from "@/components/auth/DataProtectionNotice";
import { TermsAcceptance } from "@/components/auth/TermsAcceptance";
import { FormAlert, SubmitButton } from "@/components/ui/Form";

const CONSENT_ERROR = "Para continuar tienes que aceptar las condiciones y la política de privacidad.";

/** Aceptación de condiciones para cuentas que aún no la tienen (alta con Google). Rechazar = cerrar sesión. */
export function AcceptTermsForm({ email, contactEmail }: { email: string | null; contactEmail: string }) {
  const [state, action, pending] = useActionState<AcceptState, FormData>(acceptTerms, { error: null });
  const [accepted, setAccepted] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const checkEl = useRef<HTMLInputElement | null>(null);
  const error = localError ?? (state.error === "consent" ? CONSENT_ERROR : null);

  return (
    <div className="space-y-5">
      {email && <p className="text-sm text-tinta-2">Has entrado como <strong className="break-all text-tinta">{email}</strong>.</p>}
      <form
        action={action}
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          if (!accepted) {
            e.preventDefault();
            setLocalError(CONSENT_ERROR);
            checkEl.current?.focus();
          }
        }}
      >
        <input type="hidden" name="accepted" value={accepted ? "1" : "0"} />
        <TermsAcceptance
          checked={accepted}
          onChange={(v) => {
            setAccepted(v);
            if (v) setLocalError(null);
          }}
          error={error}
          inputRef={(el) => (checkEl.current = el)}
        />
        <DataProtectionNotice />
        {state.error === "rejected" && (
          <FormAlert>No hemos podido registrar tu aceptación. Inténtalo de nuevo; si sigue fallando, cierra la sesión y vuelve a entrar.</FormAlert>
        )}
        <SubmitButton loading={pending}>Aceptar y continuar</SubmitButton>
      </form>
      <div className="border-t border-linea-suave pt-5 text-sm text-tinta-2">
        <p>
          Si no quieres aceptarlas, no usaremos tu cuenta: cierra la sesión. Para que eliminemos los datos con los que se creó, escribe a{" "}
          <a className="break-all text-cuadra underline underline-offset-2" href={`mailto:${contactEmail}?subject=Baja%20de%20mi%20cuenta`}>
            {contactEmail}
          </a>
          .
        </p>
        <form action={signOut} className="mt-3">
          <button type="submit" className="btn btn-secundario">
            Cerrar sesión
          </button>
        </form>
      </div>
    </div>
  );
}
