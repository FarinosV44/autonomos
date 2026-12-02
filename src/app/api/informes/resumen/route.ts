import { ENGINE_VERSION, SUPPORTED_YEARS, type FiscalYear } from "@cuadra/tax-engine";
import { rateLimitHeaders } from "@cuadra/shared";
import { buildReport, parseReportQuery, reportCsv } from "@/lib/report";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { loadAccount, resolveFiscalYear, summarize } from "@/server/account";
import { featureAccess } from "@/server/billing/features";
import { limiters } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/informes/resumen?year=2026[&quarter=1..4]
 *
 * CSV (UTF-8 con BOM, «;» y coma decimal) del resumen trimestral y anual del usuario con sesión.
 * La identidad sale siempre de la sesión en servidor; el nombre del fichero solo usa valores validados.
 */
const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;
const fail = (status: number, message: string, extra: Record<string, string> = {}) => Response.json({ error: message }, { status, headers: { ...NO_STORE, ...extra } });

export async function GET(req: Request) {
  const supabase = await createSessionClient();
  if (!supabase) return fail(401, "Inicia sesión para descargar tus informes");
  const state = await sessionMfaState(supabase);
  if (!state) return fail(401, "Inicia sesión para descargar tus informes");
  if (state.blocked) return fail(401, "Verifica tu segundo factor para descargar tus informes");
  const data = { user: state.user };
  if (!(await featureAccess(supabase, data.user.id, "informes")).allowed) return fail(403, "Los informes no están incluidos en tu plan");
  const rate = limiters.api.check(`informes:${data.user.id}`);
  if (!rate.ok) return fail(429, "Demasiadas descargas seguidas; espera un minuto", rateLimitHeaders(rate));

  const url = new URL(req.url);
  const query = parseReportQuery(url.searchParams.get("year"), url.searchParams.get("quarter"), resolveFiscalYear().year, SUPPORTED_YEARS);
  if (!query) return fail(400, "Ejercicio o trimestre no válidos");

  let body: string;
  try {
    const { profile, invoices, warnings, assets } = await loadAccount(supabase, data.user.id);
    // Un resumen calculado con facturas truncadas no se entrega como si estuviera completo.
    if (warnings.length > 0 || !profile) return fail(422, "No se ha podido cargar el conjunto completo de facturas; contacta con soporte");
    body = reportCsv(query.year, buildReport(summarize(profile, invoices, query.year as FiscalYear, undefined, assets)), ENGINE_VERSION, query.quarter);
  } catch {
    return fail(500, "No se ha podido generar el informe");
  }
  return new Response(body, {
    headers: { ...NO_STORE, "Content-Type": "text/csv; charset=utf-8", "X-Motor-Fiscal": ENGINE_VERSION, "Content-Disposition": `attachment; filename="resumen-fiscal-${query.year}${query.quarter ? `-${query.quarter}T` : ""}.csv"` },
  });
}
