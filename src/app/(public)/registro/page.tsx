import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/AuthForm";
import { AuthShell } from "@/components/auth/AuthShell";
import { googleAuthEnabled } from "@/lib/auth/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { accessEmailMode } from "@/server/auth/access-live";

export const metadata: Metadata = { title: "Crear cuenta", robots: { index: false }, alternates: { canonical: "/registro/" } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts); una página estática no puede llevarlo.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <AuthShell
      title="Crea tu cuenta"
      lead="Gratis y sin tarjeta. Registra tus facturas y ve cada trimestre cuánto te toca pagar y cuánto apartar."
      footer={
        <>
          ¿Ya tienes cuenta? <a className="font-semibold text-cuadra underline underline-offset-2" href="/acceso/">Entra</a>
        </>
      }
    >
      {isSupabaseConfigured() ? (
        <Suspense><AuthForm mode="signup" googleEnabled={googleAuthEnabled()} emailDelivery={accessEmailMode()} /></Suspense>
      ) : (
        <p className="rounded-lg border border-linea bg-papel p-4 text-tinta-2">
          El registro todavía no está abierto en este entorno. Mientras tanto, todas las <Link className="text-cuadra underline" href="/herramientas/">calculadoras</Link> funcionan sin cuenta.
        </p>
      )}
    </AuthShell>
  );
}
