"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState } from "react";
import { safeNext } from "@/lib/safe-next";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { PRIVACY_POLICY_VERSION } from "@/content/site";


export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const id = useId();
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<{ kind: "idle" | "loading" | "error" | "sent"; message?: string }>({ kind: "idle" });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createBrowserSupabase();
    if (!supabase) return setState({ kind: "error", message: "El acceso no está disponible en este entorno." });
    if (mode === "signup" && !consent) return setState({ kind: "error", message: "Para crear la cuenta tienes que aceptar la política de privacidad." });
    setState({ kind: "loading" });
    if (mode === "signup") {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback/?next=/app/bienvenida/`, data: { privacy_accepted: true, privacy_policy_version: PRIVACY_POLICY_VERSION } },
      });
      if (error) return setState({ kind: "error", message: translate(error.message) });
      return setState({ kind: "sent" });
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return setState({ kind: "error", message: translate(error.message) });
    router.replace(safeNext(params.get("next")));
    router.refresh();
  }

  if (state.kind === "sent") {
    return (
      <div role="status" className="rounded-md border border-cuadra/40 bg-cuadra-claro p-4">
        <p className="font-semibold">Revisa tu correo</p>
        <p className="mt-1 text-tinta-2">Te hemos enviado un enlace a {email} para confirmar la cuenta.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor={`${id}-e`} className="mb-1 block font-medium">Correo electrónico</label>
        <input id={`${id}-e`} type="email" autoComplete="email" required className="campo" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div>
        <label htmlFor={`${id}-p`} className="mb-1 block font-medium">Contraseña</label>
        <input id={`${id}-p`} type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={10} className="campo" value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby={mode === "signup" ? `${id}-ph` : undefined} />
        {mode === "signup" && <p id={`${id}-ph`} className="mt-1 text-sm text-tinta-3">Mínimo 10 caracteres.</p>}
      </div>
      {mode === "signup" && (
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 accent-[var(--color-cuadra)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            He leído la <a className="text-cuadra underline" href="/legal/privacidad/" target="_blank">política de privacidad</a>.
          </span>
        </label>
      )}
      {state.kind === "error" && <p role="alert" className="rounded-md bg-aviso-claro p-3 text-aviso">{state.message}</p>}
      <button type="submit" className="btn btn-primario w-full" disabled={state.kind === "loading"}>
        {state.kind === "loading" ? "Un momento…" : mode === "signup" ? "Crear cuenta" : "Entrar"}
      </button>
      {mode === "signin" && (
        <p className="text-sm"><a href="/recuperar/" className="text-tinta-2 underline">He olvidado mi contraseña</a></p>
      )}
    </form>
  );
}

function translate(msg: string): string {
  if (/invalid login/i.test(msg)) return "El correo o la contraseña no son correctos.";
  if (/already registered/i.test(msg)) return "Ya existe una cuenta con ese correo. Prueba a entrar.";
  if (/password/i.test(msg)) return "La contraseña no cumple los requisitos de seguridad.";
  if (/rate|too many/i.test(msg)) return "Demasiados intentos. Espera unos minutos.";
  return "No se ha podido completar. Inténtalo de nuevo.";
}
