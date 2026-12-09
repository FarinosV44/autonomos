import { ENGINE_VERSION } from "@cuadra/tax-engine";
import { cashForecastCsv } from "@/lib/cash-forecast-view";
import { madridIso } from "@/lib/madrid-date";
import { loadLatestBalance } from "@/server/liquidity";
import { csvReportRoute } from "@/server/report-route";
import { buildCashForecast, forecastInputs } from "@/server/tesoreria";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/informes/tesoreria: CSV de la predicción de tesorería de las próximas 13 semanas (plan Pro, mismo control que la página). */
export async function GET(req: Request) {
  return csvReportRoute(req, {
    feature: "tesoreria",
    limiter: "informes-tesoreria",
    file: "prevision-de-tesoreria",
    allowQuarter: false,
    build: async (c) => {
      const now = new Date();
      const balance = await loadLatestBalance(c.supabase, c.userId, madridIso(now));
      const forecast = buildCashForecast(forecastInputs(c.profile, c.invoices, c.assets, balance, now));
      if (!forecast) throw new Error("forecast");
      return cashForecastCsv(forecast.result, ENGINE_VERSION);
    },
  });
}
