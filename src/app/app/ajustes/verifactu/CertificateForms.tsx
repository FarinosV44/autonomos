"use client";

import { useActionState } from "react";
import { Alert } from "@/components/app/ui";
import { removeCertificate, uploadCertificate, type CertificateActionState } from "./actions";

function CodeField({ id, error }: { id: string; error?: string }) {
  return (
    <div>
      <label htmlFor={id} className="campo-etiqueta">Código de tu aplicación de autenticación</label>
      <input id={id} name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={12} className="campo cifra-tab" aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : `${id}-ayuda`} />
      {error ? <p className="campo-error" id={`${id}-error`}>{error}</p> : <p id={`${id}-ayuda`} className="campo-ayuda">Un código nuevo de 6 dígitos, aunque ya hayas entrado con él.</p>}
    </div>
  );
}

/** Subida del .p12 / .pfx con su contraseña y un código TOTP nuevo. */
export function UploadCertificateForm({ replacing }: { replacing: boolean }) {
  const [state, action, pending] = useActionState<CertificateActionState, FormData>(uploadCertificate, { ok: false });
  return (
    <form action={action} className="max-w-xl space-y-4" noValidate data-testid="verifactu-cert-upload">
      <div>
        <label htmlFor="certificado" className="campo-etiqueta">Archivo del certificado (.p12 o .pfx)</label>
        <input id="certificado" name="certificado" type="file" accept=".p12,.pfx,application/x-pkcs12" className="campo" aria-invalid={Boolean(state.errors?.certificado)} aria-describedby={state.errors?.certificado ? "certificado-error" : undefined} />
        {state.errors?.certificado && <p className="campo-error" id="certificado-error">{state.errors.certificado}</p>}
      </div>
      <div>
        <label htmlFor="contrasena-cert" className="campo-etiqueta">Contraseña del certificado</label>
        <input id="contrasena-cert" name="contrasena" type="password" autoComplete="off" maxLength={200} className="campo" aria-invalid={Boolean(state.errors?.contrasena)} aria-describedby={state.errors?.contrasena ? "contrasena-cert-error" : "contrasena-cert-ayuda"} />
        {state.errors?.contrasena ? (
          <p className="campo-error" id="contrasena-cert-error">{state.errors.contrasena}</p>
        ) : (
          <p id="contrasena-cert-ayuda" className="campo-ayuda">Solo la usamos para abrir el archivo. No la guardamos.</p>
        )}
      </div>
      <CodeField id="codigo-subir" error={state.errors?.codigo} />
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <button className="btn btn-primario" disabled={pending} aria-busy={pending}>
        {pending ? "Comprobando el certificado…" : replacing ? "Sustituir el certificado" : "Guardar el certificado"}
      </button>
    </form>
  );
}

/** Borrado del certificado (con código TOTP nuevo). */
export function DeleteCertificateForm() {
  const [state, action, pending] = useActionState<CertificateActionState, FormData>(removeCertificate, { ok: false });
  return (
    <form action={action} className="max-w-xl space-y-4" noValidate data-testid="verifactu-cert-delete">
      <CodeField id="codigo-borrar" error={state.errors?.codigo} />
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <button className="btn btn-secundario border-aviso text-aviso hover:border-aviso hover:bg-aviso-claro" disabled={pending} aria-busy={pending}>
        {pending ? "Borrando…" : "Borrar el certificado"}
      </button>
    </form>
  );
}
