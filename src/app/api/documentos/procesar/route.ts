import { after } from "next/server";
import { z } from "zod";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { sameOrigin } from "@/server/assistant/handler";
import { documentAiConfigured, DOCUMENT_AI_UNAVAILABLE, STALE_SECONDS } from "@/server/documents/config";
import { runDocumentJobs } from "@/server/documents/jobs";
import { limiters, readJson } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;
const Body = z.object({ ids: z.array(z.uuid()).min(1).max(20) }).strict();

/**
 * Reanuda la lectura de documentos del usuario de la sesión: pendientes o atascados («procesando» desde hace más de
 * cinco minutos). Idempotente: la transición a «procesando» es atómica en la base de datos, así que llamar varias veces
 * (desde la bandeja al volver, o a la vez que la subida) no lee dos veces el mismo documento. Responde al momento (202)
 * y procesa después de responder.
 */
export async function POST(req: Request) {
  const supabase = await createSessionClient();
  if (!supabase) return Response.json({ error: "Inicia sesión" }, { status: 401, headers: NO_STORE });
  const state = await sessionMfaState(supabase);
  if (!state || state.blocked) return Response.json({ error: "Inicia sesión" }, { status: 401, headers: NO_STORE });
  if (!sameOrigin(req) || !(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return Response.json({ error: "Petición no permitida" }, { status: 403, headers: NO_STORE });
  if (!limiters.documentsRetry.check("documents-retry:" + state.user.id).ok) return Response.json({ error: "Demasiadas peticiones seguidas; espera un minuto." }, { status: 429, headers: NO_STORE });
  if (!documentAiConfigured()) return Response.json({ error: DOCUMENT_AI_UNAVAILABLE }, { status: 503, headers: NO_STORE });
  const raw = await readJson(req, 4096);
  const body = raw.ok ? Body.safeParse(raw.value) : null;
  if (!body?.success) return Response.json({ error: "Petición no válida" }, { status: 400, headers: NO_STORE });

  // Solo documentos PROPIOS (RLS y filtro por titular) en un estado que se pueda reanudar.
  const staleBefore = new Date(Date.now() - STALE_SECONDS * 1000).toISOString();
  const { data } = await supabase
    .from("documents")
    .select("id,status,processing_started_at")
    .eq("owner_id", state.user.id)
    .in("id", body.data.ids)
    .in("status", ["uploaded", "processing"]);
  const ids = (data ?? [])
    .filter((d: { status: string; processing_started_at: string | null }) => d.status === "uploaded" || (d.processing_started_at !== null && d.processing_started_at < staleBefore))
    .map((d: { id: string }) => d.id);
  if (ids.length > 0) after(() => runDocumentJobs(state.user.id, ids).then(() => undefined));
  return Response.json({ queued: ids.length }, { status: 202, headers: NO_STORE });
}
