import { NextResponse } from "next/server";
import { SITE } from "@/content/site";
import { resolveAuthConfirm, type ConfirmSupabase } from "@/lib/auth/confirm";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { createSessionClient } from "@/lib/supabase/server";

// Nunca estática ni cacheable: consume un enlace de un solo uso y fija cookies de sesión.
export const dynamic = "force-dynamic";

/**
 * Enlace de nuestros correos de acceso (`/auth/confirm/?token_hash=…&type=…&next=…`, ver src/server/auth/email-access.ts):
 * verifyOtp con el cliente de sesión, `next` saneado con safeNext (solo rutas internas), segundo factor e incorporación como
 * en /auth/callback/. Errores → /acceso/?error=enlace. No registra la URL ni el token; la respuesta no se cachea.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const supabase = await createSessionClient();
  const to = await resolveAuthConfirm(
    { tokenHash: url.searchParams.get("token_hash"), type: url.searchParams.get("type"), next: url.searchParams.get("next") },
    {
      supabase: supabase as unknown as ConfirmSupabase | null,
      sessionState: async () => (supabase ? sessionMfaState(supabase) : null),
    },
  );
  const res = NextResponse.redirect(new URL(to, SITE.url));
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * Los analizadores de enlaces de algunos correos hacen HEAD antes de abrir: sin esta función Next respondería con GET y
 * gastaría el enlace de un solo uso. HEAD no verifica nada.
 */
export function HEAD() {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
