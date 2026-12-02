import { annualSheetCsv } from "@/lib/annual-csv";
import { isAnnualModel } from "@/lib/annual-sheet";
import { madridIso } from "@/lib/madrid-date";
import { buildAnnualSheet } from "@/server/annual";
import { csvReportRoute } from "@/server/report-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/impuestos/{390|347|190|180}/csv?year=2026
 *
 * CSV de la hoja de presentación anual (la misma que se ve en /app/impuestos/{modelo}/). Sesión con segundo factor, plan con
 * «preparación», límite de peticiones, ejercicio validado y carga completa de facturas: todo lo hace `csvReportRoute`.
 * El modelo se valida contra una lista cerrada antes de tocar nada (no llega al nombre del fichero sin validar).
 */
export async function GET(req: Request, ctx: { params: Promise<{ modelo: string }> }) {
  const { modelo } = await ctx.params;
  if (!isAnnualModel(modelo)) return Response.json({ error: "Modelo no válido" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return csvReportRoute(req, {
    feature: "preparacion",
    limiter: `hoja-anual-${modelo}`,
    file: `hoja-modelo-${modelo}`,
    allowQuarter: false,
    build: (c) => annualSheetCsv(buildAnnualSheet(modelo, { profile: c.profile, invoices: c.invoices, year: c.year, today: madridIso(), summary: c.summary, maxParties: Number.POSITIVE_INFINITY })),
  });
}
