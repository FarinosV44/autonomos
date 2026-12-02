import { ENGINE_VERSION } from "@cuadra/tax-engine";
import { buildCategoryReport, categoryReportCsv } from "@/lib/report-groups";
import { csvReportRoute } from "@/server/report-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/informes/categorias?year=2026[&quarter=1..4]: CSV de los gastos por categoría, con su parte deducible y la amortización. */
export async function GET(req: Request) {
  return csvReportRoute(req, {
    feature: "informes",
    limiter: "informes-categorias",
    file: "gastos-por-categoria",
    build: (c) =>
      categoryReportCsv(
        c.year,
        c.quarter,
        buildCategoryReport(c.invoices, c.year, c.quarter, { linkedInvoiceIds: c.summary.amortization.linkedInvoiceIds, assets: c.summary.amortization.calc?.result.assets ?? [] }),
        ENGINE_VERSION,
      ),
  });
}
