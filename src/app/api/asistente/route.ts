import { rateLimitHeaders } from "@cuadra/shared";
import { createServiceClient, createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { getModelClient } from "@/server/assistant/client";
import { assistantConfigured } from "@/server/assistant/config";
import { handleAssistantPost } from "@/server/assistant/handler";
import { featureAccess } from "@/server/billing/features";
import { limiters } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Asistente fiscal (F8): ver src/server/assistant/handler.ts y docs/ASSISTANT.md. */
export async function POST(req: Request) {
  return handleAssistantPost(req, {
    sessionClient: createSessionClient,
    mfaState: sessionMfaState,
    serviceClient: createServiceClient,
    configured: () => assistantConfigured(),
    modelClient: getModelClient,
    featureAccess: (supabase, userId) => featureAccess(supabase, userId, "asistente"),
    rateLimit: (userId) => {
      const r = limiters.assistant.check(`assistant:${userId}`);
      return { ok: r.ok, headers: rateLimitHeaders(r) };
    },
    now: () => new Date(),
  });
}
