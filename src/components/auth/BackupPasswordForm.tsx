"use client";

import { useActionState } from "react";
import { submitBackupPassword, type BackupState } from "@/app/(public)/acceso/mfa/backup-actions";
import { FormAlert, SubmitButton } from "@/components/ui/Form";

/**
 * Formulario de la contraseña de emergencia (server action, sin scripts en línea). El campo es nativo para que el
 * gestor de contraseñas lo reconozca; el error se anuncia con role="alert".
 */
export function BackupPasswordForm() {
  const [state, action, pending] = useActionState<BackupState, FormData>(submitBackupPassword, {});
  return (
    <form action={action} className="space-y-5">
      <div>
        <label htmlFor="backup-password" className="campo-etiqueta">
          Contraseña de emergencia
        </label>
        <input id="backup-password" name="password" type="password" required autoComplete="off" spellCheck={false} maxLength={512} className="campo" aria-describedby="backup-help" />
        <p id="backup-help" className="campo-ayuda">
          Solo para administradores que no pueden usar el código. Cada intento queda registrado.
        </p>
      </div>
      {state.error && <FormAlert>{state.error}</FormAlert>}
      <SubmitButton loading={pending} loadingLabel="Comprobando…">
        Entrar con la contraseña de emergencia
      </SubmitButton>
    </form>
  );
}
