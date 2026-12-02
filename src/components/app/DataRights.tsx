"use client";

import { useActionState, useState } from "react";
import { cancelAccountErasure, deleteAccount, type CancelErasureState, type DeleteAccountState } from "@/app/app/ajustes/datos-actions";
import { Alert } from "./ui/Alert";
import { AppIcon } from "./ui/icons";

/**
 * Ajustes → «Tus datos»: descargar una copia completa (arts. 15 y 20 RGPD) y borrar la cuenta (art. 17). La descarga es una
 * petición POST al servidor (ZIP en streaming, con tu sesión); el borrado es una acción de servidor con frase escrita y
 * reautenticación (código del segundo factor, contraseña o inicio de sesión reciente).
 */
export function DataExport() {
  const [state, setState] = useState<{ kind: "idle" | "busy" | "ok" | "error"; message?: string }>({ kind: "idle" });

  async function download() {
    setState({ kind: "busy" });
    try {
      const res = await fetch("/api/cuenta/exportar", { method: "POST", credentials: "same-origin" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setState({ kind: "error", message: body?.error ?? "No hemos podido preparar la descarga. Inténtalo de nuevo." });
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "mis-datos.zip";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState({ kind: "ok", message: "Descarga lista. Guarda el archivo en un sitio seguro: contiene todos tus datos." });
    } catch {
      setState({ kind: "error", message: "La descarga se ha interrumpido. Inténtalo de nuevo; si el problema sigue, escríbenos desde Contacto." });
    }
  }

  return (
    <div className="space-y-3" data-testid="data-export">
      <p className="max-w-3xl text-tinta-2">
        Un ZIP con todo lo que guardamos de ti: perfil, facturas (también en CSV), correcciones, simulaciones, alertas, presentaciones, documentos con sus archivos, conversaciones del asistente, saldos, uso, plan y consentimientos. Formato JSON legible por otros programas.
      </p>
      <button type="button" className="btn btn-primario" onClick={download} disabled={state.kind === "busy"} aria-busy={state.kind === "busy"} data-testid="data-export-button">
        <AppIcon name="download" className="size-4" />
        {state.kind === "busy" ? "Preparando tu copia…" : "Descargar todos mis datos"}
      </button>
      {state.kind === "busy" && <p className="text-sm text-tinta-3" role="status">Puede tardar un poco si tienes muchos documentos. No cierres esta página.</p>}
      {state.message && (
        <Alert tone={state.kind === "error" ? "error" : "success"}>{state.message}</Alert>
      )}
    </div>
  );
}

export type ReauthMethodProp = "totp" | "password" | "recent_login";

/** Borrado interrumpido que aún se puede anular (el acceso sigue abierto): el cron lo reanuda solo, o la persona lo reanuda o lo anula. */
function PendingErasure({ blockedByCases }: { blockedByCases: boolean }) {
  const [state, action, pending] = useActionState<CancelErasureState, FormData>(cancelAccountErasure, { ok: false });
  return (
    <div className="space-y-3" data-testid="pending-erasure">
      <Alert tone="warn" title="Tienes un borrado de cuenta sin terminar">
        {blockedByCases ? (
          <>Está detenido porque tienes una consulta o un encargo en curso: se reanudará solo cuando lo cierres o lo canceles.</>
        ) : (
          <>Quedó interrumpido y se reanudará solo en unos minutos. Si prefieres terminarlo ya, confirma de nuevo abajo.</>
        )}{" "}
        Si has cambiado de idea, puedes anularlo mientras no se haya bloqueado tu acceso: tu cuenta seguirá como estaba (una suscripción que ya se hubiera cancelado no se reactiva).
      </Alert>
      <form action={action}>
        <button className="btn btn-secundario" disabled={pending} aria-busy={pending} data-testid="cancel-erasure-button">
          {pending ? "Anulando…" : "Anular el borrado"}
        </button>
      </form>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
    </div>
  );
}

export function DeleteAccountForm({ method, pendingErasure }: { method: ReauthMethodProp; pendingErasure: { blockedByCases: boolean } | null }) {
  const [state, action, pending] = useActionState<DeleteAccountState, FormData>(deleteAccount, { ok: false });
  const [phrase, setPhrase] = useState("");
  const typed = phrase.replace(/\s+/g, " ").trim().toUpperCase() === "BORRAR MI CUENTA";
  return (
    <div className="space-y-4" data-testid="delete-account">
      {pendingErasure && <PendingErasure blockedByCases={pendingErasure.blockedByCases} />}
      <div className="max-w-3xl space-y-2 text-tinta-2">
        <p><strong className="text-tinta">Qué se borra:</strong> tu perfil, tus facturas recibidas y borradores, documentos y archivos, simulaciones, alertas, presentaciones, conversaciones del asistente, saldos, claves y conexiones, y tu usuario de acceso. No se puede deshacer: descarga antes una copia.</p>
        <p><strong className="text-tinta">Qué conservamos por ley:</strong> las facturas que hayas emitido y sus registros de facturación electrónica, y los datos de cobro de tus pagos, hasta el fin del sexto año natural posterior (art. 30 del Código de Comercio). Quedan bloqueados, sin acceso desde ninguna cuenta, y se destruyen al vencer el plazo.</p>
        <p><strong className="text-tinta">Tu suscripción</strong> se cancela en el acto, sin devolución del periodo no consumido; si crees que te corresponde, escríbenos desde Contacto.</p>
      </div>
      <form action={action} className="max-w-xl space-y-4" noValidate>
        <div>
          <label htmlFor="frase" className="campo-etiqueta">Para confirmar, escribe BORRAR MI CUENTA</label>
          <input id="frase" name="frase" autoComplete="off" autoCapitalize="characters" spellCheck={false} className="campo" value={phrase} onChange={(e) => setPhrase(e.target.value)} aria-invalid={Boolean(state.errors?.frase)} aria-describedby={state.errors?.frase ? "frase-error" : undefined} />
          {state.errors?.frase && <p className="campo-error" id="frase-error">{state.errors.frase}</p>}
        </div>
        {method === "totp" && (
          <div>
            <label htmlFor="codigo" className="campo-etiqueta">Código de tu aplicación de autenticación</label>
            <input id="codigo" name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={12} className="campo cifra-tab" aria-describedby={state.errors?.reauth ? "reauth-error" : "codigo-ayuda"} aria-invalid={Boolean(state.errors?.reauth)} />
            <p id="codigo-ayuda" className="campo-ayuda">Un código nuevo de 6 dígitos, aunque ya hayas entrado con él.</p>
          </div>
        )}
        {method === "password" && (
          <div>
            <label htmlFor="contrasena" className="campo-etiqueta">Tu contraseña</label>
            <input id="contrasena" name="contrasena" type="password" autoComplete="current-password" maxLength={200} className="campo" aria-describedby={state.errors?.reauth ? "reauth-error" : undefined} aria-invalid={Boolean(state.errors?.reauth)} />
          </div>
        )}
        {method === "recent_login" && (
          <p className="campo-ayuda">Entras con Google: por seguridad, el borrado solo se acepta si has iniciado sesión hace menos de 10 minutos. Si no, cierra la sesión, vuelve a entrar y repite.</p>
        )}
        {state.errors?.reauth && <p className="campo-error" id="reauth-error">{state.errors.reauth}</p>}
        {state.message && <Alert tone="error">{state.message}</Alert>}
        <button className="btn btn-secundario border-aviso text-aviso hover:border-aviso hover:bg-aviso-claro" disabled={pending || !typed} aria-busy={pending} data-testid="delete-account-button">
          {pending ? "Borrando tu cuenta…" : "Borrar mi cuenta definitivamente"}
        </button>
      </form>
    </div>
  );
}
