"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { CheckField, FormAlert, FormSuccess, SubmitButton, TextField } from "@/components/ui/Form";
import { Icon } from "@/components/ui/Icon";
import { PRIVACY_POLICY_VERSION } from "@/content/site";
import { PASSWORD_MIN, validateCurrentPassword, validateEmail, validateNewPassword } from "@/lib/form-validation";
import { needsMfaChallenge } from "@/lib/mfa";
import { safeNext } from "@/lib/safe-next";
import { createBrowserSupabase } from "@/lib/supabase/browser";

type Errors = { email?: string | null; password?: string | null; consent?: string | null };
type FieldEl = HTMLInputElement | HTMLTextAreaElement | null;

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [state, setState] = useState<{ kind: "idle" | "loading" | "error" | "sent"; message?: string }>({ kind: "idle" });
  const emailEl = useRef<FieldEl>(null);
  const passwordEl = useRef<FieldEl>(null);

  const check = {
    email: () => validateEmail(email),
    password: () => (mode === "signup" ? validateNewPassword(password) : validateCurrentPassword(password)),
    consent: () => (mode === "signup" && !consent ? "Para crear la cuenta tienes que aceptar la política de privacidad." : null),
  };
  const blur = (k: keyof Errors) => () => setErrors((prev) => ({ ...prev, [k]: check[k]() }));
  // Un error ya mostrado se corrige en cuanto el valor es válido, sin esperar a salir del campo.
  const onEmail = (v: string) => {
    setEmail(v);
    if (errors.email) setErrors((prev) => ({ ...prev, email: validateEmail(v) }));
  };
  const onPassword = (v: string) => {
    setPassword(v);
    if (errors.password) setErrors((prev) => ({ ...prev, password: mode === "signup" ? validateNewPassword(v) : validateCurrentPassword(v) }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: Errors = { email: check.email(), password: check.password(), consent: check.consent() };
    setErrors(next);
    if (next.email) return emailEl.current?.focus();
    if (next.password) return passwordEl.current?.focus();
    if (next.consent) return;
    const supabase = createBrowserSupabase();
    if (!supabase) return setState({ kind: "error", message: "El acceso no está disponible en este entorno." });
    setState({ kind: "loading" });
    if (mode === "signup") {
      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback/?next=/app/bienvenida/`, data: { privacy_accepted: true, privacy_policy_version: PRIVACY_POLICY_VERSION } },
      });
      if (error) return setState({ kind: "error", message: translate(error.message) });
      return setState({ kind: "sent" });
    }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) return setState({ kind: "error", message: translate(error.message) });
    const dest = safeNext(params.get("next"));
    // Con un segundo factor activado la sesión nace en aal1: falta el desafío antes de ir al destino.
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    router.replace(needsMfaChallenge(aal) ? `/acceso/mfa/?next=${encodeURIComponent(dest)}` : dest);
    router.refresh();
  }

  if (state.kind === "sent") {
    return (
      <FormSuccess title="Revisa tu correo">
        <p>
          Te hemos enviado un enlace a <strong className="break-all text-tinta">{email.trim()}</strong> para confirmar la cuenta. Si no lo ves, mira en la carpeta de spam.
        </p>
      </FormSuccess>
    );
  }

  const loading = state.kind === "loading";
  const longEnough = password.length >= PASSWORD_MIN;

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <TextField label="Correo electrónico" type="email" autoComplete="email" inputMode="email" value={email} onChange={onEmail} onBlur={blur("email")} error={errors.email} inputRef={(el) => (emailEl.current = el)} />
      <TextField
        label="Contraseña"
        type="password"
        autoComplete={mode === "signup" ? "new-password" : "current-password"}
        value={password}
        onChange={onPassword}
        onBlur={blur("password")}
        error={errors.password}
        inputRef={(el) => (passwordEl.current = el)}
        hint={mode === "signup" ? "Puedes usar una frase fácil de recordar." : undefined}
        extra={
          mode === "signup" ? (
            <p className={`mt-2 flex items-center gap-1.5 text-sm ${longEnough ? "font-medium text-cuadra" : "text-tinta-2"}`}>
              <Icon name="check" className={`size-4 ${longEnough ? "" : "opacity-30"}`} />
              {longEnough ? "Longitud suficiente" : `${password.length} de ${PASSWORD_MIN} caracteres`}
            </p>
          ) : undefined
        }
      />
      {mode === "signup" && (
        <CheckField
          checked={consent}
          onChange={(v) => {
            setConsent(v);
            if (v) setErrors((prev) => ({ ...prev, consent: null }));
          }}
          error={errors.consent}
          label={
            <>
              He leído la{" "}
              <a className="text-cuadra underline underline-offset-2" href="/legal/privacidad/" target="_blank" rel="noopener noreferrer">
                política de privacidad
                <span className="sr-only"> (se abre en una pestaña nueva)</span>
              </a>
              .
            </>
          }
        />
      )}
      {state.kind === "error" && <FormAlert>{state.message}</FormAlert>}
      <SubmitButton loading={loading}>{mode === "signup" ? "Crear cuenta" : "Entrar"}</SubmitButton>
      {mode === "signin" && (
        <p className="text-center text-sm">
          <a href="/recuperar/" className="text-tinta-2 underline underline-offset-4 hover:text-tinta">
            He olvidado mi contraseña
          </a>
        </p>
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
