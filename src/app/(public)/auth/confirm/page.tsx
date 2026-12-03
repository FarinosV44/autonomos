import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { ConfirmLinkButton } from "@/components/auth/ConfirmLinkButton";
import { FormAlert } from "@/components/ui/Form";
import { parseConfirmParams } from "@/lib/auth/confirm";

export const metadata: Metadata = { title: "Confirmar enlace", robots: { index: false, follow: false } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts, ruta estricta) y lee el enlace de la URL.
export const dynamic = "force-dynamic";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/**
 * Página intermedia del enlace de nuestros correos de acceso (`/auth/confirm/?token_hash=…&type=signup|recovery&next=…`).
 * NO verifica nada al cargar: un botón hace verifyOtp desde el navegador (ver src/lib/auth/confirm.ts y docs/EMAIL.md).
 */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const p = parseConfirmParams({ tokenHash: first(q.token_hash), type: first(q.type), next: first(q.next) });
  if (!p.ok) {
    return (
      <AuthShell title="Enlace no válido">
        <div className="space-y-5">
          <FormAlert>El enlace no es válido o está incompleto. Copia el enlace completo del correo o pide uno nuevo.</FormAlert>
          <p className="text-tinta-2">
            <a className="font-semibold text-cuadra underline underline-offset-2" href="/acceso/">
              Entrar
            </a>{" "}
            ·{" "}
            <a className="font-semibold text-cuadra underline underline-offset-2" href="/recuperar/">
              Crear una contraseña nueva
            </a>
          </p>
        </div>
      </AuthShell>
    );
  }
  const signup = p.type === "signup";
  return (
    <AuthShell
      title={signup ? "Confirma tu cuenta" : "Crea una contraseña nueva"}
      lead={signup ? "Pulsa el botón para confirmar tu correo y entrar en tu cuenta." : "Pulsa el botón para continuar y elegir tu contraseña nueva."}
    >
      <ConfirmLinkButton type={p.type} tokenHash={p.tokenHash} next={p.next} />
    </AuthShell>
  );
}
