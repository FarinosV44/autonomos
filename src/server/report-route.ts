import "server-only";
import { ENGINE_VERSION, SUPPORTED_YEARS, type FiscalYear } from "@cuadra/tax-engine";
import { rateLimitHeaders } from "@cuadra/shared";
import { parseReportQuery } from "@/lib/report";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { createSessionClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { madridIso } from "@/lib/madrid-date";
import { loadAccount, resolveFiscalYear, summarize, type ProfileRow } from "@/server/account";
import { featureAccess, type FeatureId } from "@/server/billing/features";
import { limiters } from "@/server/http";

/**
 * Plantilla común de las descargas CSV de /app/informes/: sesión con segundo factor, acceso a la función según el plan,
 * límite de peticiones, ejercicio y trimestre validados, carga completa de las facturas (nunca un informe con datos
 * truncados) y cabeceras sin caché. La identidad sale SIEMPRE de la sesión del servidor; el nombre del fichero solo usa
 * valores validados.
 */
const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;
const fail = (status: number, message: string, extra: Record<string, string> = {}) => Response.json({ error: message }, { status, headers: { ...NO_STORE, ...extra } });

type Account = Awaited<ReturnType<typeof loadAccount>>;
export interface ReportContext {
  year: FiscalYear;
  quarter: 1 | 2 | 3 | 4 | null;
  invoices: Account["invoices"];
  profile: ProfileRow;
  /** Resumen del ejercicio (se calcula solo si el informe lo lee). */
  readonly summary: ReturnType<typeof summarize>;
  /** Cliente de SESIÓN y titular (para informes que leen algo más que las facturas, p. ej. el saldo de la tesorería). */
  supabase: SupabaseClient;
  userId: string;
  assets: Account["assets"];
}

export async function csvReportRoute(req: Request, opts: { feature: FeatureId; limiter: string; file: string; build: (ctx: ReportContext) => string | Promise<string>; allowQuarter?: boolean; /** "today": informe a fecha de hoy (sin ?year= ni ?quarter=; el fichero lleva la fecha). */ period?: "query" | "today" }): Promise<Response> {
  const supabase = await createSessionClient();
  if (!supabase) return fail(401, "Inicia sesión para descargar tus informes");
  const state = await sessionMfaState(supabase);
  if (!state) return fail(401, "Inicia sesión para descargar tus informes");
  if (state.blocked) return fail(401, "Verifica tu segundo factor para descargar tus informes");
  if (!(await featureAccess(supabase, state.user.id, opts.feature)).allowed) return fail(403, "Este informe no está incluido en tu plan");
  const rate = limiters.api.check(`${opts.limiter}:${state.user.id}`);
  if (!rate.ok) return fail(429, "Demasiadas descargas seguidas; espera un minuto", rateLimitHeaders(rate));

  const url = new URL(req.url);
  const asOfToday = opts.period === "today";
  const query = asOfToday ? { year: resolveFiscalYear().year, quarter: null } : parseReportQuery(url.searchParams.get("year"), opts.allowQuarter === false ? null : url.searchParams.get("quarter"), resolveFiscalYear().year, SUPPORTED_YEARS);
  if (!query) return fail(400, "Ejercicio o trimestre no válidos");

  let body: string;
  try {
    const { profile, invoices, warnings, assets } = await loadAccount(supabase, state.user.id);
    // Un informe calculado con datos truncados no se entrega como si estuviera completo.
    if (warnings.length > 0 || !profile) return fail(422, "No se ha podido cargar el conjunto completo de tus datos; contacta con soporte");
    const year = query.year as FiscalYear;
    let summary: ReturnType<typeof summarize> | null = null;
    body = await opts.build({
      year,
      quarter: query.quarter,
      invoices,
      profile,
      supabase,
      userId: state.user.id,
      assets,
      get summary() {
        return (summary ??= summarize(profile, invoices, year, undefined, assets));
      },
    });
  } catch {
    return fail(500, "No se ha podido generar el informe");
  }
  return new Response(body, {
    headers: { ...NO_STORE, "Content-Type": "text/csv; charset=utf-8", "X-Motor-Fiscal": ENGINE_VERSION, "Content-Disposition": `attachment; filename="${opts.file}-${asOfToday ? madridIso() : `${query.year}${query.quarter ? `-${query.quarter}T` : ""}`}.csv"` },
  });
}
