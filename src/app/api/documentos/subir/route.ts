import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { rateLimitHeaders } from "@cuadra/shared";
import { createServiceClient, createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { documentAiConfigured } from "@/server/documents/config";
import { runDocumentJobs } from "@/server/documents/jobs";
import { heicSupported } from "@/server/documents/preprocess";
import { documentConsents } from "@/server/documents/store";
import { checkStorage } from "@/server/billing/limits";
import { handleDocumentUpload } from "@/server/documents/upload";
import { loadUploadVolume } from "@/server/documents/volume";
import { limiters } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Subida de tickets y facturas para leerlos con IA: ver src/server/documents/upload.ts y docs/DOCUMENT-AI.md. */
export async function POST(req: Request) {
  return handleDocumentUpload(req, {
    sessionClient: createSessionClient,
    mfaState: sessionMfaState,
    configured: () => documentAiConfigured(),
    serviceClient: createServiceClient,
    rateLimit: (userId, tier) => {
      const r = tier === "standard" ? limiters.documentsStandard.check("documents-standard:" + userId) : limiters.documents.check("documents:" + userId);
      return { ok: r.ok, headers: rateLimitHeaders(r) };
    },
    volume: (supabase, userId) => loadUploadVolume(supabase, userId),
    consents: documentConsents,
    heicSupported,
    // La lectura sigue después de responder: el usuario puede cerrar la página y volver luego.
    schedule: (userId, ids) => after(() => runDocumentJobs(userId, ids).then(() => undefined)),
    newId: randomUUID,
    storage: checkStorage,
  });
}
