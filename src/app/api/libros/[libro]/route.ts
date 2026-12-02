import { rateLimitHeaders } from "@cuadra/shared";
import { gastosCsv, ingresosCsv, LEDGER_FILE_LABEL, type LedgerKind } from "@/lib/ledger-csv";
import { madridIso } from "@/lib/madrid-date";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { featureAccess } from "@/server/billing/features";
import { limiters } from "@/server/http";
import { LedgerTooLargeError, loadLedger, parseLedgerQuery } from "@/server/ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/libros/ingresos | /api/libros/gastos ?year=2026&quarter=1..4
 *
 * Descarga CSV (UTF-8 con BOM, «;» y coma decimal) del libro registro del usuario con sesión.
 * La identidad sale SIEMPRE de la sesión de Supabase en servidor (nunca de la petición); las
 * consultas van con cliente de sesión (RLS) y filtro owner_id. Sin sesión: 401 sin detalles.
 * El nombre del fichero se construye solo con valores validados, nunca con texto del cliente.
 */
const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;

const fail = (status: number, message: string, extra: Record<string, string> = {}) =>
  Response.json({ error: message }, { status, headers: { ...NO_STORE, ...extra } });

export async function GET(req: Request, ctx: { params: Promise<{ libro: string }> }) {
  const { libro } = await ctx.params;
  if (libro !== "ingresos" && libro !== "gastos") return fail(404, "Libro no encontrado");
  const kind: LedgerKind = libro;

  const supabase = await createSessionClient();
  if (!supabase) return fail(401, "Inicia sesión para descargar tus libros");
  const state = await sessionMfaState(supabase);
  if (!state) return fail(401, "Inicia sesión para descargar tus libros");
  // Con segundo factor verificado, la descarga exige una sesión aal2 (verificada en el servidor).
  if (state.blocked) return fail(401, "Verifica tu segundo factor para descargar tus libros");
  const data = { user: state.user };

  if (!(await featureAccess(supabase, data.user.id, "libros")).allowed) return fail(403, "Los libros no están incluidos en tu plan");

  // Límite por usuario (cada descarga recorre todas las facturas del ejercicio).
  const rate = limiters.api.check(`libros:${data.user.id}`);
  if (!rate.ok) return fail(429, "Demasiadas descargas seguidas; espera un minuto", rateLimitHeaders(rate));

  const url = new URL(req.url);
  const query = parseLedgerQuery(url.searchParams.get("year"), url.searchParams.get("quarter"), Number(madridIso().slice(0, 4)));
  if (!query) return fail(400, "Ejercicio o trimestre no válidos");

  let view;
  try {
    view = await loadLedger(supabase, data.user.id, query.year, query.quarter);
  } catch (e) {
    // Nunca se entrega un libro recortado como si estuviera completo.
    if (e instanceof LedgerTooLargeError) return fail(422, "El ejercicio tiene demasiadas facturas para exportarlo de una vez; contacta con soporte");
    return fail(500, "No se ha podido generar el libro");
  }

  // Un libro al que le faltan facturas no se entrega como si estuviera completo.
  if (view.skipped > 0) return fail(422, "Hay facturas con importes o fechas fuera de rango y el libro estaría incompleto; revísalas o contacta con soporte");

  const body = kind === "ingresos" ? ingresosCsv(view.year, view.ledger.issued, view.invoices) : gastosCsv(view.year, view.ledger.received, view.invoices, view.amortization.linkedInvoiceIds);
  const filename = `${LEDGER_FILE_LABEL[kind]}-${view.year}${view.quarter ? `-${view.quarter}T` : ""}.csv`;
  return new Response(body, {
    headers: {
      ...NO_STORE,
      "Content-Type": "text/csv; charset=utf-8",
      "X-Motor-Fiscal": view.ledger.engineVersion,
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
