"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createBrowserSupabase } from "@/lib/supabase/browser";

export function RequestResetForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "sent" | "error">("idle");
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const supabase = createBrowserSupabase();
        if (!supabase) return setState("error");
        setState("loading");
        // Respuesta idéntica exista o no la cuenta (no revelar qué correos están registrados).
        await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback/?next=/app/nueva-contrasena/` });
        setState("sent");
      }}
    >
      <div>
        <label htmlFor="rp-email" className="mb-1 block font-medium">Correo electrónico</label>
        <input id="rp-email" type="email" required autoComplete="email" className="campo" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {state === "sent" && <p role="status" className="text-cuadra">Si existe una cuenta con ese correo, recibirás un enlace para crear una contraseña nueva.</p>}
      {state === "error" && <p role="alert" className="text-aviso">El acceso no está disponible en este entorno.</p>}
      <button className="btn btn-primario w-full" disabled={state === "loading"}>Enviar enlace</button>
    </form>
  );
}

export function NewPasswordForm() {
  const router = useRouter();
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="max-w-md space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (pw.length < 10) return setMsg("Mínimo 10 caracteres.");
        const supabase = createBrowserSupabase();
        const { error } = (await supabase?.auth.updateUser({ password: pw })) ?? { error: new Error("x") };
        if (error) return setMsg("No se ha podido cambiar. Pide un enlace nuevo.");
        router.replace("/app/");
      }}
    >
      <div>
        <label htmlFor="np" className="mb-1 block font-medium">Contraseña nueva</label>
        <input id="np" type="password" autoComplete="new-password" minLength={10} required className="campo" value={pw} onChange={(e) => setPw(e.target.value)} />
      </div>
      {msg && <p role="alert" className="text-aviso">{msg}</p>}
      <button className="btn btn-primario">Guardar contraseña</button>
    </form>
  );
}
