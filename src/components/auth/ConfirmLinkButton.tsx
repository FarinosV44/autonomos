"use client";

import { useState } from "react";
import { FormAlert, SubmitButton } from "@/components/ui/Form";
import { confirmInBrowser, type ConfirmType } from "@/lib/auth/confirm";
import { createBrowserSupabase } from "@/lib/supabase/browser";

const LABEL: Record<ConfirmType, string> = { signup: "Confirmar mi cuenta", recovery: "Continuar para cambiar la contraseña" };
const AGAIN: Record<ConfirmType, { href: string; label: string }> = {
  signup: { href: "/acceso/", label: "Ir a entrar" },
  recovery: { href: "/recuperar/", label: "Pedir otro enlace" },
};

/**
 * Botón de /auth/confirm/: el enlace solo se verifica al pulsarlo, desde el navegador (src/lib/auth/confirm.ts). Al cargar la
 * página no se llama a Supabase. Tras verificar, navegación completa al destino para que el servidor lea la sesión nueva.
 */
export function ConfirmLinkButton({ type, tokenHash, next }: { type: ConfirmType; tokenHash: string; next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-5"
      noValidate
      data-testid="confirm-link"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        const supabase = createBrowserSupabase();
        const r = await confirmInBrowser(supabase ? supabase.auth : null, { ok: true, type, tokenHash, next });
        if (r.ok) return window.location.replace(r.to);
        setBusy(false);
        setError(r.message);
      }}
    >
      {error && (
        <FormAlert>
          {error}{" "}
          <a className="font-semibold underline underline-offset-2" href={AGAIN[type].href}>
            {AGAIN[type].label}
          </a>
        </FormAlert>
      )}
      <SubmitButton loading={busy}>{LABEL[type]}</SubmitButton>
    </form>
  );
}
