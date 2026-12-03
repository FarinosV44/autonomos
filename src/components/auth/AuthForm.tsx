"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { DataProtectionNotice } from "@/components/auth/DataProtectionNotice";
import { GoogleButton, OrDivider } from "@/components/auth/GoogleButton";
import { TermsAcceptance } from "@/components/auth/TermsAcceptance";
import { VerifyEmailScreen, type ResendResult } from "@/components/auth/VerifyEmailScreen";
import { FormAlert, SubmitButton, TextField } from "@/components/ui/Form";
import { Icon } from "@/components/ui/Icon";
import { signUpWithEmail } from "@/app/(public)/registro/actions";
import { PRIVACY_POLICY_VERSION } from "@/content/site";
import { authErrorMessage, startGoogleSignIn } from "@/lib/auth/google";
import { PASSWORD_MIN, validateCurrentPassword, validateEmail, validateNewPassword } from "@/lib/form-validation";
import { needsMfaChallenge } from "@/lib/mfa";
import { safeNext } from "@/lib/safe-next";
import { createBrowserSupabase } from "@/lib/supabase/browser";

type Errors = { email?: string | null; password?: string | null; consent?: string | null };
type FieldEl = HTMLInputElement | HTMLTextAreaElement | null;

const CONSENT_ERROR = "Para crear la cuenta tienes que aceptar las condiciones y la política de privacidad.";

/**
 * emailDelivery (solo alta): "app" = acción del servidor y nuestro correo por Resend; "supabase" (por defecto) = signUp desde el
 * navegador como siempre. Lo decide la página en el servidor (accessEmailMode).
 */
export function AuthForm({ mode, googleEnabled = false, emailDelivery = "supabase" }: { mode: "signin" | "signup"; googleEnabled?: boolean; emailDelivery?: "app" | "supabase" }) {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [state, setState] = useState<{ kind: "idle" | "loading" | "error" | "sent"; message?: string }>({ kind: "idle" });
  const [google, setGoogle] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const emailEl = useRef<FieldEl>(null);
  const passwordEl = useRef<FieldEl>(null);
  const consentEl = useRef<HTMLInputElement | null>(null);
  // Error que escribe /auth/callback/ (?error=google, enlace, ...): solo códigos conocidos.
  const urlError = authErrorMessage(params.get("error"));

  const check = {
    email: () => validateEmail(email),
    password: () => (mode === "signup" ? validateNewPassword(password) : validateCurrentPassword(password)),
    consent: () => (mode === "signup" && !consent ? CONSENT_ERROR : null),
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

  const emailRedirectTo = () => `${window.location.origin}/auth/callback/?next=/app/bienvenida/`;

  async function withGoogle() {
    if (google.busy) return;
    const supabase = createBrowserSupabase();
    if (!supabase) return setGoogle({ busy: false, error: "El acceso no está disponible en este entorno." });
    setGoogle({ busy: true, error: null });
    const dest = mode === "signup" ? "/app/bienvenida/" : safeNext(params.get("next"));
    const error = await startGoogleSignIn(supabase.auth, window.location.origin, dest);
    // Si todo va bien el navegador ya está yendo a Google; solo se llega aquí con error.
    if (error) setGoogle({ busy: false, error });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: Errors = { email: check.email(), password: check.password(), consent: check.consent() };
    setErrors(next);
    if (next.email) return emailEl.current?.focus();
    if (next.password) return passwordEl.current?.focus();
    if (next.consent) return consentEl.current?.focus();
    if (mode === "signup" && emailDelivery === "app") {
      setState({ kind: "loading" });
      // En el servidor (src/server/auth/email-access.ts): mismas validaciones y consentimiento, límites y nuestro correo de
      // confirmación por Resend. La respuesta no revela si el correo ya tenía cuenta.
      const r = await signUpWithEmail({ email: email.trim(), password, consent }).catch(() => ({ ok: false as const, message: "No se ha podido completar. Inténtalo de nuevo." }));
      if (!r.ok) return setState({ kind: "error", message: r.message });
      return setState({ kind: "sent" });
    }
    const supabase = createBrowserSupabase();
    if (!supabase) return setState({ kind: "error", message: "El acceso no está disponible en este entorno." });
    setState({ kind: "loading" });
    if (mode === "signup") {
      // Modo Supabase (sin RESEND_API_KEY): desde el navegador, con el límite de Supabase por IP de cada persona.
      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: emailRedirectTo(), data: { privacy_accepted: true, privacy_policy_version: PRIVACY_POLICY_VERSION } },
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
      <VerifyEmailScreen
        email={email.trim()}
        onResend={() => (emailDelivery === "app" ? signUpWithEmail({ email: email.trim(), password, consent, resend: true }) : resendFromBrowser(email.trim(), emailRedirectTo()))}
        onChangeEmail={() => {
          setState({ kind: "idle" });
          requestAnimationFrame(() => emailEl.current?.focus());
        }}
      />
    );
  }

  const loading = state.kind === "loading";
  const longEnough = password.length >= PASSWORD_MIN;

  return (
    <div className="space-y-5">
      {urlError && <FormAlert>{urlError}</FormAlert>}
      {googleEnabled && (
        <>
          <div>
            <GoogleButton onClick={withGoogle} busy={google.busy} describedBy="google-nota" />
            <p id="google-nota" className="mt-2 text-center text-sm text-tinta-2">
              {mode === "signin" ? "Si aún no tienes cuenta, se creará al continuar. " : ""}Antes de entrar te pediremos que aceptes las condiciones.
            </p>
            {mode === "signin" && (
              <div className="mt-3">
                <DataProtectionNotice />
              </div>
            )}
            {google.error && (
              <div className="mt-3">
                <FormAlert>{google.error}</FormAlert>
              </div>
            )}
          </div>
          <OrDivider>o con tu correo</OrDivider>
        </>
      )}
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
            ) : (
              <p className="mt-2 text-right text-sm">
                <a href="/recuperar/" className="font-medium text-cuadra underline underline-offset-4 hover:text-tinta">
                  ¿Has olvidado tu contraseña?
                </a>
              </p>
            )
          }
        />
        {mode === "signup" && (
          <>
            <TermsAcceptance
              checked={consent}
              onChange={(v) => {
                setConsent(v);
                if (v) setErrors((prev) => ({ ...prev, consent: null }));
              }}
              error={errors.consent}
              inputRef={(el) => (consentEl.current = el)}
            />
            <DataProtectionNotice />
          </>
        )}
        {state.kind === "error" && <FormAlert>{state.message}</FormAlert>}
        <SubmitButton loading={loading}>{mode === "signup" ? "Crear cuenta" : "Entrar"}</SubmitButton>
      </form>
    </div>
  );
}

/** «Reenviar el correo» en el modo Supabase (como antes: desde el navegador). */
async function resendFromBrowser(email: string, redirectTo: string): Promise<ResendResult> {
  const supabase = createBrowserSupabase();
  if (!supabase) return { ok: false, message: "El envío no está disponible en este entorno." };
  const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: redirectTo } });
  if (!error) return { ok: true };
  return {
    ok: false,
    message: /rate|too many|seconds/i.test(error.message) ? "Has pedido demasiados correos. Espera unos minutos antes de volver a intentarlo." : "No se ha podido reenviar el correo. Inténtalo de nuevo en un momento.",
  };
}

function translate(msg: string): string {
  if (/invalid login/i.test(msg)) return "El correo o la contraseña no son correctos.";
  if (/already registered/i.test(msg)) return "Ya existe una cuenta con ese correo. Prueba a entrar.";
  if (/password/i.test(msg)) return "La contraseña no cumple los requisitos de seguridad.";
  if (/rate|too many/i.test(msg)) return "Demasiados intentos. Espera unos minutos.";
  return "No se ha podido completar. Inténtalo de nuevo.";
}
