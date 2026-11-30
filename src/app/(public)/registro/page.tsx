import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/AuthForm";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Crear cuenta", robots: { index: false }, alternates: { canonical: "/registro/" } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts); una página estática no puede llevarlo.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-[750]">Crea tu cuenta</h1>
      <p className="mt-2 text-tinta-2">Gratis y sin tarjeta. Registra tus facturas y ve cada trimestre cuánto te toca pagar y cuánto apartar.</p>
      <div className="mt-8">
        {isSupabaseConfigured() ? (
          <Suspense><AuthForm mode="signup" /></Suspense>
        ) : (
          <p className="rounded-md border border-linea bg-blanco p-4 text-tinta-2">
            El registro todavía no está abierto en este entorno. Mientras tanto, todas las <Link className="text-cuadra underline" href="/herramientas/">calculadoras</Link> funcionan sin cuenta.
          </p>
        )}
      </div>
      <p className="mt-6 text-sm text-tinta-2">
        ¿Ya tienes cuenta? <Link className="text-cuadra underline" href="/acceso/">Entra</Link>
      </p>
    </div>
  );
}
