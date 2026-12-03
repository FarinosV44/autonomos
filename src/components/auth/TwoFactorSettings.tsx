"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { disableTwoFactor, notifyMfaEnabled } from "@/app/app/ajustes/seguridad/actions";
import { FormAlert, SubmitButton, TextField } from "@/components/ui/Form";
import { cancelEnrollment, formatSecret, loadMfaStatus, startEnrollment, translateMfaError, validateTotp, verifyCode, type Enrollment, type MfaStatus } from "@/lib/mfa";
import { createBrowserSupabase } from "@/lib/supabase/browser";

type View = { kind: "loading" } | { kind: "unavailable" } | { kind: "status"; status: MfaStatus; notice?: string } | { kind: "enrolling"; enrollment: Enrollment };

/**
 * Activar o desactivar la verificación en dos pasos (TOTP). El QR lo genera Supabase como imagen SVG en un data URL
 * (img-src ya permite data:); junto al QR se da la clave para teclearla a mano. Sin scripts en línea.
 */
/** Error ya traducido que devuelve la acción del servidor. */
class DisableError extends Error {}

export function TwoFactorSettings() {
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const codeEl = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const headingEl = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    const supabase = createBrowserSupabase();
    if (!supabase) return setView({ kind: "unavailable" });
    loadMfaStatus(supabase.auth.mfa)
      .then((status) => setView({ kind: "status", status }))
      .catch(() => setView({ kind: "unavailable" }));
  }, []);

  // Al pasar a la inscripción, el foco va al campo del código: es lo siguiente tras escanear.
  const enrolling = view.kind === "enrolling";
  useEffect(() => {
    if (enrolling) codeEl.current?.focus();
  }, [enrolling]);

  const reset = () => {
    setCode("");
    setCodeError(null);
    setFailed(null);
  };

  async function enable() {
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    reset();
    setBusy(true);
    try {
      setView({ kind: "enrolling", enrollment: await startEnrollment(supabase.auth.mfa) });
    } catch {
      setFailed("No se ha podido iniciar la activación. Inténtalo de nuevo.");
    }
    setBusy(false);
  }

  async function submit(e: React.FormEvent, mode: "confirm" | "disable", factorId: string) {
    e.preventDefault();
    const err = validateTotp(code);
    setCodeError(err);
    setFailed(null);
    if (err) return codeEl.current?.focus();
    const supabase = createBrowserSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      if (mode === "confirm") await verifyCode(supabase.auth.mfa, factorId, code);
      else {
        // La retirada se hace en el servidor (comprueba el código y avisa por correo solo si sale bien).
        const r = await disableTwoFactor(factorId, code);
        if (!r.ok) throw new DisableError(r.message);
      }
    } catch (x) {
      setBusy(false);
      setFailed(x instanceof DisableError ? x.message : translateMfaError(x instanceof Error ? x.message : ""));
      setCode("");
      return codeEl.current?.focus();
    }
    // Aviso por correo de la activación: el servidor la comprueba con Auth; si falla, no afecta a la pantalla.
    if (mode === "confirm") void notifyMfaEnabled().catch(() => {});
    setBusy(false);
    reset();
    setView({ kind: "status", status: mode === "confirm" ? { kind: "on", factorId } : { kind: "off" }, notice: mode === "confirm" ? "Verificación en dos pasos activada." : "Verificación en dos pasos desactivada." });
    router.refresh();
    setTimeout(() => headingEl.current?.focus(), 0);
  }

  if (view.kind === "loading") return <p role="status" className="text-tinta-2">Cargando…</p>;
  if (view.kind === "unavailable") return <FormAlert>No se ha podido cargar la configuración de seguridad en este entorno.</FormAlert>;

  if (view.kind === "enrolling") {
    const { enrollment } = view;
    return (
      <form className="max-w-xl space-y-6" noValidate onSubmit={(e) => submit(e, "confirm", enrollment.factorId)}>
        <ol className="space-y-6">
          <li>
            <p className="font-semibold">1. Escanea el código QR</p>
            <p className="mt-1 text-tinta-2">Con una aplicación de autenticación (Google Authenticator, Microsoft Authenticator, 1Password, Aegis…).</p>
            {enrollment.qr && (
              // eslint-disable-next-line @next/next/no-img-element -- data URL SVG generado por Supabase
              <img src={enrollment.qr} alt="Código QR para añadir esta cuenta a tu aplicación de autenticación" width={192} height={192} className="mt-3 size-48 rounded-lg border border-linea bg-blanco p-2" />
            )}
          </li>
          <li>
            <p className="font-semibold">¿No puedes escanearlo? Escribe la clave a mano</p>
            <p className="mt-1">
              <span className="sr-only">Clave de configuración: </span>
              <code className="inline-block break-all rounded-md border border-linea bg-papel px-3 py-2 font-mono text-base tracking-wider">{formatSecret(enrollment.secret)}</code>
            </p>
            <p className="mt-1 text-sm text-tinta-2">Tipo de clave: basada en tiempo. Trátala como una contraseña: no la compartas.</p>
          </li>
          <li>
            <p className="font-semibold">2. Escribe el código que muestra la aplicación</p>
            <div className="mt-3">
              <TextField label="Código de 6 dígitos" value={code} onChange={setCode} error={codeError} inputMode="numeric" autoComplete="one-time-code" maxLength={7} inputRef={(x) => (codeEl.current = x)} />
            </div>
          </li>
        </ol>
        {failed && <FormAlert>{failed}</FormAlert>}
        <div className="flex flex-wrap gap-3">
          <div className="min-w-48 flex-1">
            <SubmitButton loading={busy} loadingLabel="Comprobando…">
              Activar
            </SubmitButton>
          </div>
          <button
            type="button"
            className="btn btn-secundario btn-lg"
            disabled={busy}
            onClick={async () => {
              const supabase = createBrowserSupabase();
              if (supabase) await cancelEnrollment(supabase.auth.mfa, enrollment.factorId).catch(() => {});
              reset();
              setView({ kind: "status", status: { kind: "off" } });
            }}
          >
            Cancelar
          </button>
        </div>
      </form>
    );
  }

  const { status, notice } = view;
  return (
    <div className="max-w-xl space-y-5">
      <h2 ref={headingEl} tabIndex={-1} className="text-xl font-semibold outline-none">
        Verificación en dos pasos
      </h2>
      {notice && (
        <p role="status" className="rounded-lg border border-cuadra/30 bg-cuadra-claro p-3.5 font-medium text-cuadra-oscuro">
          {notice}
        </p>
      )}
      {status.kind === "off" ? (
        <>
          <p className="text-tinta-2">
            Añade una segunda comprobación al entrar: además de tu contraseña, un código de 6 dígitos que genera una aplicación en tu móvil. Protege tu cuenta aunque alguien conozca tu contraseña.
          </p>
          <p>
            Estado: <strong>desactivada</strong>
          </p>
          {failed && <FormAlert>{failed}</FormAlert>}
          <button type="button" className="btn btn-primario" disabled={busy} aria-busy={busy} onClick={enable}>
            Activar verificación en dos pasos
          </button>
        </>
      ) : (
        <form className="space-y-5" noValidate onSubmit={(e) => submit(e, "disable", status.factorId)}>
          <p>
            Estado: <strong>activada</strong>. Al entrar te pediremos el código de tu aplicación.
          </p>
          <TextField label="Código de 6 dígitos para desactivarla" value={code} onChange={setCode} error={codeError} inputMode="numeric" autoComplete="one-time-code" maxLength={7} hint="Por seguridad, para desactivarla hay que confirmar con un código vigente." inputRef={(x) => (codeEl.current = x)} />
          {failed && <FormAlert>{failed}</FormAlert>}
          <button type="submit" className="btn btn-secundario" disabled={busy} aria-busy={busy}>
            {busy ? "Comprobando…" : "Desactivar verificación en dos pasos"}
          </button>
        </form>
      )}
    </div>
  );
}
