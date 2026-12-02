import { ENGINE_VERSION } from "@cuadra/tax-engine";
import { buildClientReport, clientReportCsv } from "@/lib/report-groups";
import { csvReportRoute } from "@/server/report-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/informes/clientes?year=2026[&quarter=1..4]: CSV de los ingresos por cliente (facturas emitidas confirmadas). */
export async function GET(req: Request) {
  return csvReportRoute(req, {
    feature: "informes",
    limiter: "informes-clientes",
    file: "ingresos-por-cliente",
    build: (c) => clientReportCsv(c.year, c.quarter, buildClientReport(c.invoices, c.year, c.quarter), ENGINE_VERSION),
  });
}
