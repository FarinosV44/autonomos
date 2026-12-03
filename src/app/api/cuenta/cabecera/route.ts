import { NextResponse } from "next/server";
import { PRICING_APPROVED } from "@/content/pricing";
import { createSessionClient } from "@/lib/supabase/server";
import { loadEntitlements, loadPlans } from "@/server/billing/entitlements";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * Lo mínimo para la cabecera pública con sesión: la inicial del correo y el nombre del plan efectivo (el mismo cálculo que
 * la píldora del menú de la app). Nunca devuelve el correo ni otros datos. Sin sesión válida, 401.
 */
export async function GET() {
  const supabase = await createSessionClient();
  const { data } = supabase ? await supabase.auth.getUser() : { data: { user: null } };
  const user = data.user;
  if (!supabase || !user) return NextResponse.json({ signedIn: false }, { status: 401, headers: NO_STORE });
  const initial = (user.email ?? "?").trim().charAt(0).toUpperCase() || "?";
  let plan: string | null = null;
  let free = false;
  if (PRICING_APPROVED) {
    const [ent, plans] = await Promise.all([loadEntitlements(supabase, user.id), loadPlans()]);
    const name = plans.find((p) => p.id === ent.plan)?.name ?? ent.plan;
    free = ent.plan === "free";
    plan = `${name}${ent.granted ? " · cortesía" : ""}`;
  }
  return NextResponse.json({ signedIn: true, initial, plan, free }, { headers: NO_STORE });
}
