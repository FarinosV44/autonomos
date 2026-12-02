import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SessionMfaState } from "@/lib/supabase/mfa-session";
import { sameOrigin } from "@/server/assistant/handler";
import { exportEntries, type ExportSource, type ExportSubject } from "./export";
import { zipStream } from "./zip";

/**
 * POST /api/cuenta/exportar: descarga de TODOS los datos del titular (arts. 15 y 20 RGPD) en un ZIP.
 * Orden: sesión (401) → segundo factor si lo tiene (401: `blocked` = factor verificado y sesión aún aal1) → mismo origen (403, CSRF) →
 * límite por minuto y por usuario (429) → ZIP generado en streaming con el CLIENTE DE SESIÓN (RLS), sin service_role. Una fila de
 * auditoría con solo recuentos. Nunca cacheable.
 */
export interface ExportDeps {
  sessionClient(): Promise<SupabaseClient | null>;
  mfaState(supabase: SupabaseClient): Promise<SessionMfaState | null>;
  source(supabase: SupabaseClient): ExportSource;
  rateLimit(userId: string): { ok: boolean; headers: Record<string, string> };
  /** Deja constancia de la exportación (solo recuentos). No debe impedir la descarga si falla. */
  audit(userId: string, meta: Record<string, unknown>): Promise<void>;
  now(): Date;
}

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;
const fail = (status: number, error: string, extra: Record<string, string> = {}) => Response.json({ error }, { status, headers: { ...NO_STORE, ...extra } });

export function exportFileName(now: Date): string {
  return `mis-datos-asesoria-fiscal-digital-${now.toISOString().slice(0, 10)}.zip`;
}

export function subjectOf(state: SessionMfaState): ExportSubject {
  const u = state.user;
  const providers = Array.isArray(u.app_metadata?.providers) ? (u.app_metadata.providers as unknown[]).filter((p): p is string => typeof p === "string") : [];
  return {
    userId: u.id,
    email: u.email ?? null,
    createdAt: u.created_at ?? null,
    lastSignInAt: u.last_sign_in_at ?? null,
    providers,
    mfaEnabled: (u.factors ?? []).some((f) => f.status === "verified"),
  };
}

export async function handleExport(req: Request, deps: ExportDeps): Promise<Response> {
  const supabase = await deps.sessionClient();
  if (!supabase) return fail(401, "Inicia sesión para descargar tus datos");
  const state = await deps.mfaState(supabase);
  if (!state) return fail(401, "Inicia sesión para descargar tus datos");
  if (state.blocked) return fail(401, "Verifica tu segundo factor para descargar tus datos");
  if (!sameOrigin(req)) return fail(403, "Petición no permitida");
  const userId = state.user.id;
  const rate = deps.rateLimit(userId);
  if (!rate.ok) return fail(429, "Has pedido varias copias seguidas: espera un minuto.", rate.headers);

  const now = deps.now();
  const subject = subjectOf(state);
  const entries = exportEntries(deps.source(supabase), subject, now, undefined, (section, n) => {
    // Señal de aislamiento: se registra la sección y el recuento, nunca el contenido.
    console.error("[data-export] filas ajenas descartadas", section, n);
  });
  try {
    await deps.audit(userId, { kind: "export" });
  } catch {
    console.error("[data-export] no se pudo registrar la auditoría");
  }
  return new Response(zipStream(entries, now), {
    status: 200,
    headers: { ...NO_STORE, ...rate.headers, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${exportFileName(now)}"` },
  });
}
