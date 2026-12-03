import { SITE } from "@/content/site";
import { buildInvoicePdf } from "@/lib/invoice-pdf";
import { samplePdfData } from "../sample";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PDF de ejemplo de la vista previa (datos ficticios). Solo con UI_PREVIEW=1 y nunca en producción. */
export async function GET() {
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) return new Response("Not found", { status: 404 });
  const pdf = buildInvoicePdf(samplePdfData(new Date("2026-12-03T10:00:00Z")));
  return new Response(Buffer.from(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="factura-A-2026-0007.pdf"', "Cache-Control": "no-store" },
  });
}
