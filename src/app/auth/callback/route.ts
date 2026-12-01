import { NextResponse } from "next/server";
import { PRIVACY_POLICY_VERSION, SITE } from "@/content/site";
import { resolveAuthCallback, type CallbackSupabase } from "@/lib/auth/callback";
import { CONSENT_COOKIE, hasConsentCookie } from "@/lib/auth/google";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { createServiceClient, createSessionClient } from "@/lib/supabase/server";

// Nunca estática ni cacheable: canjea un código de un solo uso y fija cookies de sesión.
export const dynamic = "force-dynamic";

/**
 * Retorno de Supabase Auth: OAuth de Google y enlaces de correo (PKCE). Canjea el código, valida `next` (solo rutas
 * internas), respeta el segundo factor y lleva a la incorporación a quien aún no la ha hecho. No registra la URL ni el
 * código; la respuesta no se cachea (el Referrer-Policy global del sitio ya limita el Referer al origen).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const supabase = await createSessionClient();
  const to = await resolveAuthCallback(
    { code: url.searchParams.get("code"), next: url.searchParams.get("next"), error: url.searchParams.get("error"), errorCode: url.searchParams.get("error_code") },
    {
      supabase: supabase as unknown as CallbackSupabase | null,
      sessionState: async () => (supabase ? sessionMfaState(supabase) : null),
      consentMarked: hasConsentCookie(req.headers.get("cookie")),
      recordPrivacyConsent: async (userId) => {
        const service = createServiceClient();
        if (!service) return;
        // Solo si aún no consta: nunca pisa una aceptación anterior.
        await service.from("profiles").update({ privacy_accepted_at: new Date().toISOString(), privacy_policy_version: PRIVACY_POLICY_VERSION }).eq("id", userId).is("privacy_accepted_at", null);
      },
    },
  );
  const res = NextResponse.redirect(new URL(to, SITE.url));
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(CONSENT_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
