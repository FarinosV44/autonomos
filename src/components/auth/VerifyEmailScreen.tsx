"use client";

import { useEffect, useRef, useState } from "react";
import { FormAlert } from "@/components/ui/Form";
import { Icon } from "@/components/ui/Icon";
import { createBrowserSupabase } from "@/lib/supabase/browser";

/** Bandeja de entrada del proveedor más habitual (solo abre la bandeja, nunca redacta nada). */
export function webmailUrl(email: string): string | null {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (domain === "gmail.com" || domain === "googlemail.com") return "https://mail.google.com/mail/u/0/";
  if (["outlook.com", "outlook.es", "hotmail.com", "hotmail.es", "live.com", "msn.com"].includes(domain)) return "https://outlook.live.com/mail/0/inbox";
  if (domain === "yahoo.com" || domain === "yahoo.es") return "https://mail.yahoo.com/";
  if (domain === "icloud.com" || domain === "me.com") return "https://www.icloud.com/mail";
  return null;
}

export const RESEND_COOLDOWN_S = 60;

/**
 * «Revisa tu correo» tras el alta con correo. No da la cuenta por verificada: la verificación ocurre al abrir el
 * enlace (que pasa por /auth/callback/). Permite reenviar (con espera para no saturar el envío) y corregir la dirección.
 */
export function VerifyEmailScreen({ email, redirectTo, onChangeEmail }: { email: string; redirectTo: string; onChangeEmail: () => void }) {
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_S);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const mail = webmailUrl(email);

  // El foco pasa al título: quien usa lector de pantalla oye que el formulario ha sido sustituido.
  useEffect(() => titleRef.current?.focus(), []);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function resend() {
    if (cooldown > 0 || state === "sending") return;
    const supabase = createBrowserSupabase();
    if (!supabase) {
      setState("error");
      return setMessage("El envío no está disponible en este entorno.");
    }
    setState("sending");
    setMessage(null);
    const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: redirectTo } });
    if (error) {
      setState("error");
      setMessage(/rate|too many|seconds/i.test(error.message) ? "Has pedido demasiados correos. Espera unos minutos antes de volver a intentarlo." : "No se ha podido reenviar el correo. Inténtalo de nuevo en un momento.");
      return setCooldown(RESEND_COOLDOWN_S);
    }
    setState("sent");
    setCooldown(RESEND_COOLDOWN_S);
  }

  return (
    <div className="text-center" data-testid="verify-email">
      <span aria-hidden className="mx-auto grid size-14 place-items-center rounded-full bg-cuadra-claro text-cuadra">
        <Icon name="mail" className="size-7" />
      </span>
      <h2 ref={titleRef} tabIndex={-1} className="mt-4 text-2xl font-[750] outline-none">
        Revisa tu correo
      </h2>
      <p className="mt-2 text-tinta-2">
        Te hemos enviado un enlace a <strong className="break-all text-tinta">{email}</strong> para confirmar tu cuenta.
      </p>

      <ol className="mx-auto mt-6 max-w-sm list-decimal space-y-1 rounded-lg border border-linea-suave bg-papel py-4 pl-9 pr-4 text-left text-sm text-tinta-2">
        <li>Abre el correo de Asesoría Fiscal Digital.</li>
        <li>Pulsa el enlace para confirmar la cuenta.</li>
        <li>Entrarás directamente a tu área para terminar de configurarla.</li>
      </ol>

      <div className="mt-6 flex flex-col gap-3">
        {mail && (
          <a className="btn btn-primario btn-lg w-full" href={mail} target="_blank" rel="noopener noreferrer">
            Abrir mi correo
            <span className="sr-only"> (se abre en una pestaña nueva)</span>
          </a>
        )}
        <button type="button" className="btn btn-secundario btn-lg w-full" onClick={resend} disabled={cooldown > 0 || state === "sending"} aria-disabled={cooldown > 0 || state === "sending"} data-testid="resend">
          {state === "sending" ? "Enviando…" : "Reenviar el correo"}
        </button>
        {cooldown > 0 && state !== "sending" && <p className="text-sm text-tinta-2">Podrás reenviarlo en {cooldown} s.</p>}
        <div role="status" aria-live="polite">
          {state === "sent" && <p className="text-sm font-medium text-cuadra">Correo reenviado. Revisa también el spam.</p>}
        </div>
        {state === "error" && message && <FormAlert>{message}</FormAlert>}
        <button type="button" className="text-sm text-tinta-2 underline underline-offset-4 hover:text-tinta" onClick={onChangeEmail}>
          Me he equivocado de correo
        </button>
      </div>

      <p className="mt-6 text-sm text-tinta-2">Si no lo ves en unos minutos, mira en la carpeta de spam o correo no deseado.</p>
    </div>
  );
}
