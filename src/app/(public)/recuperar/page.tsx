import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { RequestResetForm } from "@/components/auth/PasswordForms";

export const metadata: Metadata = { title: "Recuperar contraseña", robots: { index: false } };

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
      <RequestResetForm />
    </AuthShell>
  );
}
