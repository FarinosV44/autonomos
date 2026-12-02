import { createServiceClient } from "@/lib/supabase/server";
import { cronAuthorised } from "@/server/billing/reconcile";
import { stripe } from "@/server/billing/stripe";
import { resumePendingErasures } from "@/server/privacy/resume";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Reanudación de borrados de cuenta que quedaron a medias (cron externo, p. ej. cada 15 minutos) y depuración de lo conservado
 * cuyo plazo legal ha vencido. Autenticada con `Authorization: Bearer <BILLING_CRON_SECRET>` (tiempo constante); sin el secreto
 * configurado (24 caracteres o más) responde 401 a todos. Sin cuerpo.
 */
export async function POST(req: Request) {
  if (!cronAuthorised(req.headers.get("authorization"), process.env.BILLING_CRON_SECRET)) return Response.json({ error: "No autorizado" }, { status: 401 });
  const db = createServiceClient();
  if (!db) return Response.json({ error: "No configurado" }, { status: 503 });
  try {
    return Response.json(await resumePendingErasures(db, stripe()), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[erase-resume]", e instanceof Error ? e.name : "error");
    return Response.json({ error: "Error al reanudar" }, { status: 500 });
  }
}
