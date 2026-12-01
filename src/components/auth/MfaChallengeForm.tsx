"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FormAlert, SubmitButton, TextField } from "@/components/ui/Form";
import { loadMfaStatus, translateMfaError, validateTotp, verifyCode } from "@/lib/mfa";
import { createBrowserSupabase } from "@/lib/supabase/browser";

/**
 * Desafío del segundo factor tras la contraseña. `next` llega ya validado por el servidor (safeNext): solo rutas
 * internas. Al verificar, la sesión pasa a aal2 (cookies del cliente) y se navega a `next`.
 */
export function MfaChallengeForm({ next }: { next: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const el = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const supabase = createBrowserSupabase();
    if (!supabase) return setUnavailable(true);
    loadMfaStatus(supabase.auth.mfa)
      .then((s) => (s.kind === "on" ? setFactorId(s.factorId) : router.replace("/app/ajustes/seguridad/")))
      .catch(() => setUnavailable(true));
  }, [router]);

  if (unavailable) return <FormAlert>No se ha podido cargar la verificación. Vuelve a entrar con tu contraseña.</FormAlert>;

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const err = validateTotp(code);
        setError(err);
        setFailed(null);
        if (err) return el.current?.focus();
        const supabase = createBrowserSupabase();
        if (!supabase || !factorId) return;
        setLoading(true);
        try {
          await verifyCode(supabase.auth.mfa, factorId, code);
        } catch (x) {
          setLoading(false);
          setFailed(translateMfaError(x instanceof Error ? x.message : ""));
          setCode("");
          return el.current?.focus();
        }
        router.replace(next);
        router.refresh();
      }}
    >
      <TextField
        label="Código de verificación"
        value={code}
        onChange={setCode}
        onBlur={() => code && setError(validateTotp(code))}
        error={error}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        hint="Los 6 dígitos que muestra tu aplicación de autenticación. Cambian cada 30 segundos."
        inputRef={(x) => (el.current = x)}
      />
      {failed && <FormAlert>{failed}</FormAlert>}
      <SubmitButton loading={loading || factorId === null} loadingLabel={factorId === null ? "Cargando…" : "Comprobando…"}>
        Verificar
      </SubmitButton>
    </form>
  );
}
