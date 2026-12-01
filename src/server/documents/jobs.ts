import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { ocrAllowanceFor } from "@/server/billing/document-limits";
import { getDocumentModelClient } from "./client";
import { USD_EUR } from "./config";
import { prepareForModel } from "./preprocess";
import { processDocument, type ProcessResult } from "./process";
import { supabaseDocumentStore } from "./store";

/** Procesa en orden los documentos indicados del usuario de la sesión (ya comprobada por quien llama). */
export async function runDocumentJobs(userId: string, ids: readonly string[]): Promise<ProcessResult[]> {
  const service = createServiceClient();
  if (!service) return ids.map(() => ({ status: "skipped" as const, error: "disabled" }));
  const client = await getDocumentModelClient();
  const deps = {
    store: supabaseDocumentStore(service),
    client,
    prepare: prepareForModel,
    allowance: (u: string) => ocrAllowanceFor(service, u),
    now: () => new Date(),
    usdEur: USD_EUR,
  };
  const out: ProcessResult[] = [];
  for (const id of ids) out.push(await processDocument(deps, userId, id).catch((): ProcessResult => ({ status: "error", error: "model_unavailable" })));
  return out;
}
