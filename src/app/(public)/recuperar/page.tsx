import type { Metadata } from "next";
import { RequestResetForm } from "@/components/auth/PasswordForms";

export const metadata: Metadata = { title: "Recuperar contraseña", robots: { index: false } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts); una página estática no puede llevarlo.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-[750]">Recupera tu contraseña</h1>
      <p className="mt-2 text-tinta-2">Te enviaremos un enlace para crear una nueva.</p>
      <div className="mt-8"><RequestResetForm /></div>
    </div>
  );
}
