import { ENGINE_VERSION } from "@cuadra/tax-engine";
import { amortizationCsv } from "@/lib/report-groups";
import { csvReportRoute } from "@/server/report-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/informes/amortizaciones?year=2026: CSV del cuadro de amortización por bien (calendario completo de cada bien). */
export async function GET(req: Request) {
  return csvReportRoute(req, {
    feature: "amortizaciones",
    limiter: "informes-amortizaciones",
    file: "cuadro-de-amortizacion",
    allowQuarter: false,
    build: (c) => amortizationCsv(c.summary.amortization.calc?.result.assets ?? [], ENGINE_VERSION),
  });
}
