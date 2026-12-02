import { rateLimitHeaders } from "@cuadra/shared";
import { createServiceClient, createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { handleExport } from "@/server/privacy/export-handler";
import { sessionExportSource } from "@/server/privacy/export-source";
import { limiters } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Descarga de todos los datos del titular (arts. 15 y 20 RGPD): ver src/server/privacy/export-handler.ts y docs/PRIVACY-RIGHTS.md. */
export async function POST(req: Request) {
  return handleExport(req, {
    sessionClient: createSessionClient,
    mfaState: sessionMfaState,
    source: sessionExportSource,
    rateLimit: (userId) => {
      const r = limiters.dataExport.check("data-export:" + userId);
      return { ok: r.ok, headers: rateLimitHeaders(r) };
    },
    audit: async (userId, meta) => {
      const db = createServiceClient();
      if (!db) return;
      await db.from("audit_log").insert({ actor_kind: "user", actor_id: userId, action: "data.exported", subject_table: "profiles", subject_id: userId, client_id: userId, meta });
    },
    now: () => new Date(),
  });
}
