import { createServiceClient } from "@/lib/supabase/server";
import { cronAuthorised } from "@/server/billing/reconcile";
import { ownersWithUnsentRecords, remissionEnabled, submitPendingRecords } from "@/server/verifactu/remission";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Margen para no pasar de maxDuration: no se empieza otro titular pasado este tiempo. */
const BUDGET_MS = 200_000;

/**
 * Remisión VERI*FACTU periódica (cron externo, p. ej. cada 2-5 minutos): envía a la AEAT los registros pendientes de cada
 * titular con certificado vigente, uno tras otro, respetando el control de flujo de cada cadena (verifactu_remission_claim).
 * Autenticada con su propio secreto, `Authorization: Bearer <VERIFACTU_CRON_SECRET>` (tiempo constante, como las demás rutas de
 * cron; no comparte el de facturación); sin él configurado (24 caracteres o más) responde 401 a todos. Sin cuerpo. Sin VERIFACTU_REMISSION_ENABLED=1 no envía nada.
 * Solo devuelve recuentos: nunca datos de facturas ni de titulares.
 */
export async function POST(req: Request) {
  if (!cronAuthorised(req.headers.get("authorization"), process.env.VERIFACTU_CRON_SECRET)) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!remissionEnabled()) return Response.json({ ok: true, enabled: false }, { headers: { "Cache-Control": "no-store" } });
  const db = createServiceClient();
  if (!db) return Response.json({ error: "No configurado" }, { status: 503 });
  const started = Date.now();
  const totals = { owners: 0, sent: 0, accepted: 0, unconfirmed: 0, rejected: 0, errors: 0, failed: 0 };
  try {
    for (const owner of await ownersWithUnsentRecords(db, new Date())) {
      if (Date.now() - started > BUDGET_MS) break;
      totals.owners++;
      try {
        const r = await submitPendingRecords(owner);
        totals.sent += r.sent;
        totals.accepted += r.accepted;
        totals.unconfirmed += r.unconfirmed;
        totals.rejected += r.rejected;
        totals.errors += r.errors;
      } catch (e) {
        totals.failed++;
        console.error("[verifactu-remision]", e instanceof Error ? e.name : "error");
      }
    }
    return Response.json({ ok: true, enabled: true, ...totals }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[verifactu-remision]", e instanceof Error ? e.name : "error");
    return Response.json({ error: "Error en la remisión" }, { status: 500 });
  }
}
