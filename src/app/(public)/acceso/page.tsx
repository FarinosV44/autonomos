import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/AuthForm";
import { AuthShell } from "@/components/auth/AuthShell";
import { googleAuthEnabled } from "@/lib/auth/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Entrar", robots: { index: false }, alternates: { canonical: "/acceso/" } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts); una página estática no puede llevarlo.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <AuthShell
      title="Entra en tu cuenta"
      lead="Tus cifras, tus plazos y tus facturas, donde las dejaste."
      footer={
        <>
          ¿No tienes cuenta? <a className="font-semibold text-cuadra underline underline-offset-2" href="/registro/">Créala gratis</a>
        </>
      }
    >
      {isSupabaseConfigured() ? (
        <Suspense><AuthForm mode="signin" googleEnabled={googleAuthEnabled()} /></Suspense>
      ) : (
        <p className="rounded-lg border border-linea bg-papel p-4 text-tinta-2">El acceso todavía no está abierto en este entorno.</p>
      )}
    </AuthShell>
  );
}
