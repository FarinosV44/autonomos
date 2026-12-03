import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { RequestResetForm } from "@/components/auth/PasswordForms";
import { accessEmailMode } from "@/server/auth/access-live";

export const metadata: Metadata = { title: "Recuperar contraseña", robots: { index: false } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts); una página estática no puede llevarlo.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <AuthShell
      title="Recupera tu contraseña"
      lead="Te enviaremos un enlace para crear una nueva."
      footer={
        <>
          ¿La recordaste? <a className="font-semibold text-cuadra underline underline-offset-2" href="/acceso/">Vuelve a entrar</a>
        </>
      }
    >
      <RequestResetForm emailDelivery={accessEmailMode()} />
    </AuthShell>
  );
}
