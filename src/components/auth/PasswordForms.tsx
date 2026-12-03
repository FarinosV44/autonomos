"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { notifyPasswordChanged } from "@/app/app/ajustes/seguridad/actions";
import { FormAlert, FormSuccess, SubmitButton, TextField } from "@/components/ui/Form";
import { PASSWORD_MIN, validateEmail, validateNewPassword } from "@/lib/form-validation";
import { createBrowserSupabase } from "@/lib/supabase/browser";

export function RequestResetForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "sent" | "error">("idle");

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
        const supabase = createBrowserSupabase();
        if (!supabase) return setState("error");
        setState("loading");
        // Respuesta idéntica exista o no la cuenta (no revelar qué correos están registrados).
        await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/callback/?next=/app/nueva-contrasena/` });
        setState("sent");
      }}
    >
      <TextField label="Correo electrónico" type="email" autoComplete="email" inputMode="email" value={email} onChange={setEmail} onBlur={() => setError(validateEmail(email))} error={error} hint="El correo con el que te registraste." />
      {state === "error" && <FormAlert>El acceso no está disponible en este entorno.</FormAlert>}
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
        const supabase = createBrowserSupabase();
        const { error: updateError } = (await supabase?.auth.updateUser({ password: pw })) ?? { error: new Error("x") };
        if (updateError) {
          setLoading(false);
          return setFailed("No se ha podido cambiar. Pide un enlace nuevo.");
        }
        // Aviso por correo (lo comprueba el servidor con la sesión); un fallo no impide seguir.
        await notifyPasswordChanged().catch(() => {});
        router.replace("/app/");
      }}
    >
      <TextField label="Contraseña nueva" type="password" autoComplete="new-password" value={pw} onChange={setPw} onBlur={() => setError(validateNewPassword(pw))} error={error} hint={`Mínimo ${PASSWORD_MIN} caracteres.`} />
      {failed && <FormAlert>{failed}</FormAlert>}
      <SubmitButton loading={loading}>Guardar contraseña</SubmitButton>
    </form>
  );
}
