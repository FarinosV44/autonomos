import { toIcs } from "@cuadra/tax-engine";
import { rateLimitHeaders } from "@cuadra/shared";
import { alarmDaysByModel } from "@/lib/alerts";
import { madridIso } from "@/lib/madrid-date";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { relevantDeadlines, type ProfileRow } from "@/server/account";
import { loadAlerts } from "@/server/alerts";
import { featureAccess } from "@/server/billing/features";
import { limiters } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/calendario/avisos.ics
 *
 * Calendario con los plazos del perfil del usuario (próximos 14 meses) y un aviso (VALARM) por cada
 * modelo con alerta. La identidad sale de la sesión en servidor; sin sesión, 401 sin detalles.
 */
const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;
const fail = (status: number, message: string, extra: Record<string, string> = {}) => Response.json({ error: message }, { status, headers: { ...NO_STORE, ...extra } });

export async function GET() {
  const supabase = await createSessionClient();
  if (!supabase) return fail(401, "Inicia sesión para descargar tu calendario");
  const state = await sessionMfaState(supabase);
  if (!state) return fail(401, "Inicia sesión para descargar tu calendario");
  if (state.blocked) return fail(401, "Verifica tu segundo factor para descargar tu calendario");
  const data = { user: state.user };
  if (!(await featureAccess(supabase, data.user.id, "alertas")).allowed) return fail(403, "Los avisos no están incluidos en tu plan");
  const rate = limiters.api.check(`ics:${data.user.id}`);
  if (!rate.ok) return fail(429, "Demasiadas descargas seguidas; espera un minuto", rateLimitHeaders(rate));

  const { data: profile } = await supabase.from("profiles").select("entity_type,irpf_regime,has_employees,rents_premises,intra_eu,vat_regime").eq("id", data.user.id).single<ProfileRow>();
  if (!profile) return fail(404, "Completa tu perfil para generar el calendario");
  const alerts = await loadAlerts(supabase, data.user.id);
  const today = madridIso();
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCMonth(limit.getUTCMonth() + 14);
  const until = limit.toISOString().slice(0, 10);
  const deadlines = relevantDeadlines(profile, today).filter((d) => d.date <= until);
  const body = toIcs(deadlines, new Date().toISOString(), undefined, { alarmDaysByModel: alarmDaysByModel(alerts) });
  return new Response(body, {
    headers: { ...NO_STORE, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="calendario-fiscal-con-avisos.ics"' },
  });
}
