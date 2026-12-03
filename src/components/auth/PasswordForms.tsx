"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { changePassword } from "@/app/app/ajustes/seguridad/actions";
import { FormAlert, FormSuccess, SubmitButton, TextField } from "@/components/ui/Form";
import { PASSWORD_MIN, validateEmail, validateNewPassword } from "@/lib/form-validation";
import { requestPasswordReset } from "@/app/(public)/recuperar/actions";
import { createBrowserSupabase } from "@/lib/supabase/browser";

/** emailDelivery: "app" = acción del servidor y nuestro correo por Resend; "supabase" (por defecto) = desde el navegador. */
export function RequestResetForm({ emailDelivery = "supabase" }: { emailDelivery?: "app" | "supabase" }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "sent" | "error">("idle");
  const [failure, setFailure] = useState<string | null>(null);

  if (state === "sent") {
    return (
      <FormSuccess title="Revisa tu correo">
        <p>Si existe una cuenta con ese correo, recibirás un enlace para crear una contraseña nueva.</p>
      </FormSuccess>
    );
  }

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const err = validateEmail(email);
        setError(err);
        if (err) return;
        if (emailDelivery === "app") {
          setState("loading");
          // En el servidor (src/server/auth/email-access.ts): respuesta idéntica exista o no la cuenta; nuestro correo por Resend.
          const r = await requestPasswordReset({ email: email.trim() }).catch(() => ({ ok: false as const, message: "No se ha podido completar. Inténtalo de nuevo." }));
          if (!r.ok) {
            setFailure(r.message);
            return setState("error");
          }
          return setState("sent");
        }
        // Modo Supabase (sin RESEND_API_KEY): desde el navegador, como siempre (límite de Supabase por IP de cada persona).
        const supabase = createBrowserSupabase();
        if (!supabase) {
          setFailure("El acceso no está disponible en este entorno.");
          return setState("error");
        }
        setState("loading");
        // Respuesta idéntica exista o no la cuenta (no revelar qué correos están registrados).
        await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/callback/?next=/app/nueva-contrasena/` });
        setState("sent");
      }}
    >
      <TextField label="Correo electrónico" type="email" autoComplete="email" inputMode="email" value={email} onChange={setEmail} onBlur={() => setError(validateEmail(email))} error={error} hint="El correo con el que te registraste." />
      {state === "error" && failure && <FormAlert>{failure}</FormAlert>}
      <SubmitButton loading={state === "loading"}>Enviar enlace</SubmitButton>
    </form>
  );
}

export function NewPasswordForm() {
  const router = useRouter();
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  return (
    <form
      className="max-w-md space-y-5"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const err = validateNewPassword(pw);
        setError(err);
        setFailed(null);
        if (err) return;
        setLoading(true);
        // Se cambia en el servidor con la sesión; el aviso por correo sale solo si Supabase confirma el cambio.
        const r = await changePassword(pw).catch(() => ({ ok: false as const, message: "No se ha podido cambiar. Pide un enlace nuevo." }));
        if (!r.ok) {
          setLoading(false);
          return setFailed(r.message);
        }
        router.replace("/app/");
      }}
    >
      <TextField label="Contraseña nueva" type="password" autoComplete="new-password" value={pw} onChange={setPw} onBlur={() => setError(validateNewPassword(pw))} error={error} hint={`Mínimo ${PASSWORD_MIN} caracteres.`} />
      {failed && <FormAlert>{failed}</FormAlert>}
      <SubmitButton loading={loading}>Guardar contraseña</SubmitButton>
    </form>
  );
}
