import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MfaChallengeForm } from "@/components/auth/MfaChallengeForm";
import { AuthShell } from "@/components/auth/AuthShell";
import { needsMfaChallenge } from "@/lib/mfa";
import { safeNext } from "@/lib/safe-next";
import { createSessionClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Verificación en dos pasos", robots: { index: false } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts) y lee la sesión.
export const dynamic = "force-dynamic";

/**
 * Segundo paso tras la contraseña. El destino (`next`) se valida aquí con safeNext: solo rutas internas, así que
 * no hay redirección abierta. Sin sesión → /acceso/; sin factor activado → ajustes de seguridad para activarlo;
 * ya verificada (aal2) → directa al destino.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const sp = await searchParams;
  const next = safeNext(Array.isArray(sp.next) ? sp.next[0] : sp.next);
  const supabase = await createSessionClient();
  if (!supabase) redirect("/acceso/");
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/acceso/?next=${encodeURIComponent(next)}`);
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === "aal2") redirect(next);
  if (!needsMfaChallenge(aal)) redirect("/app/ajustes/seguridad/");

  return (
    <AuthShell title="Verifica tu identidad" lead="Introduce el código de tu aplicación de autenticación para continuar.">
      <MfaChallengeForm next={next} />
    </AuthShell>
  );
}
