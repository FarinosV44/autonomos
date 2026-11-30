import { NextResponse } from "next/server";
import { SITE } from "@/content/site";
import { safeNext } from "@/lib/safe-next";
import { createSessionClient } from "@/lib/supabase/server";

/** Intercambia el código del enlace de correo por una sesión. Solo redirige a rutas internas. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next");
  const next = safeNext(nextParam);
  if (code) {
    const supabase = await createSessionClient();
    if (supabase) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) return NextResponse.redirect(new URL(next, SITE.url));
    }
  }
  return NextResponse.redirect(new URL("/acceso/?error=enlace", SITE.url));
}
