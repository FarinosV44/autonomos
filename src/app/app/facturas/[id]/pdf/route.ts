import { buildInvoicePdf } from "@/lib/invoice-pdf";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { limiters } from "@/server/http";
import { loadInvoicePdfData } from "@/server/verifactu/invoice-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /app/facturas/{id}/pdf/ — PDF de una factura emitida y registrada en VERI*FACTU, con su QR tributario.
 * Solo el titular con sesión (y segundo factor si lo tiene activado): la identidad sale de la sesión en servidor y la lectura va
 * con el cliente de sesión (RLS) filtrando por titular. Una factura ajena, inexistente o sin registro responde 404, igual.
 */
const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status: number, message: string) => Response.json({ error: message }, { status, headers: NO_STORE });

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "Factura no encontrada");
  const supabase = await createSessionClient();
  if (!supabase) return fail(401, "Inicia sesión para descargar la factura");
  const state = await sessionMfaState(supabase);
  if (!state) return fail(401, "Inicia sesión para descargar la factura");
  if (state.blocked) return fail(401, "Verifica tu segundo factor para descargar la factura");

  const rate = limiters.api.check(`factura-pdf:${state.user.id}`);
  if (!rate.ok) return fail(429, "Demasiadas descargas seguidas; espera un minuto");

  const data = await loadInvoicePdfData(supabase, state.user.id, id, new Date());
  if (!data) return fail(404, "Factura no encontrada");
  const pdf = buildInvoicePdf(data);
  // Nombre del fichero solo con caracteres seguros (la serie admite otros signos ASCII).
  const file = `factura-${data.numSerie.replace(/[^A-Za-z0-9-]/g, "_")}.pdf`;
  return new Response(Buffer.from(pdf), {
    status: 200,
    headers: { ...NO_STORE, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file}"` },
  });
}
