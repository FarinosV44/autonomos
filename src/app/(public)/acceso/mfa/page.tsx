import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { BackupPasswordForm } from "@/components/auth/BackupPasswordForm";
import { MfaChallengeForm } from "@/components/auth/MfaChallengeForm";
import { hasVerifiedTotp, totpFresh } from "@/lib/mfa-gate";
import { isAdminAreaPath } from "@/lib/security/csp";
import { safeNext } from "@/lib/safe-next";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { createSessionClient } from "@/lib/supabase/server";
import { ADMIN_STRONG_AUTH_MAX_AGE_S } from "@/server/admin/access";
import { backupPasswordConfigured } from "@/server/admin/backup";
import { adminPendingStrongAuth } from "@/server/admin/guard";

export const metadata: Metadata = { title: "Verificación en dos pasos", robots: { index: false } };

// Dinámica: lleva nonce de CSP por petición (src/proxy.ts) y lee la sesión.
export const dynamic = "force-dynamic";

/**
 * Segundo paso tras la contraseña. El destino (`next`) se valida aquí con safeNext: solo rutas internas, así que
 * no hay redirección abierta. Sin sesión → /acceso/; sin factor activado → ajustes de seguridad para activarlo;
 * ya verificada (aal2; y, hacia /admin, con el código de hace ≤ 12 h) → directa al destino.
 * La contraseña de emergencia solo se ofrece si el destino es /admin y la sesión es de un staff admin activo.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[]; backup?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(Array.isArray(sp.next) ? sp.next[0] : sp.next);
  const supabase = await createSessionClient();
  if (!supabase) redirect("/acceso/");
  const state = await sessionMfaState(supabase);
  if (!state) redirect(`/acceso/?next=${encodeURIComponent(next)}`);
  if (!hasVerifiedTotp(state.user.factors)) redirect("/app/ajustes/seguridad/");
  const toAdmin = isAdminAreaPath(next);
  const fresh = state.aal === "aal2" && (!toAdmin || totpFresh(state.amr, Math.floor(Date.now() / 1000), ADMIN_STRONG_AUTH_MAX_AGE_S));
  if (fresh) redirect(next);

  const backupAvailable = toAdmin && backupPasswordConfigured(process.env) && (await adminPendingStrongAuth()) !== null;
  const showBackup = backupAvailable && sp.backup === "1";
  const here = `/acceso/mfa/?next=${encodeURIComponent(next)}`;

  return (
    <AuthShell
      title={showBackup ? "Contraseña de emergencia" : "Verifica tu identidad"}
      lead={showBackup ? "Sustituye al código de tu aplicación solo para entrar en el backoffice." : "Introduce el código de tu aplicación de autenticación para continuar."}
      footer={
        backupAvailable ? (
          showBackup ? (
            <a className="text-cuadra underline underline-offset-2" href={here}>
              Volver al código de verificación
            </a>
          ) : (
            <>
              ¿No puedes usar el código?{" "}
              <a className="text-tinta-2 underline underline-offset-2 hover:text-tinta" href={`${here}&backup=1`}>
                Usar contraseña de emergencia
              </a>
            </>
          )
        ) : undefined
      }
    >
      {showBackup ? <BackupPasswordForm /> : <MfaChallengeForm next={next} />}
    </AuthShell>
  );
}
