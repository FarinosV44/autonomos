import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/AuthForm";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Entrar", robots: { index: false }, alternates: { canonical: "/acceso/" } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts); una página estática no puede llevarlo.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-[750]">Entra en tu cuenta</h1>
      <div className="mt-8">
        {isSupabaseConfigured() ? (
          <Suspense><AuthForm mode="signin" /></Suspense>
        ) : (
          <p className="rounded-md border border-linea bg-blanco p-4 text-tinta-2">El acceso todavía no está abierto en este entorno.</p>
        )}
      </div>
      <p className="mt-6 text-sm text-tinta-2">
        ¿No tienes cuenta? <Link className="text-cuadra underline" href="/registro/">Créala gratis</Link>
      </p>
    </div>
  );
}
