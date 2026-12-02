import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { runErasure, type ErasurePorts } from "./erase";
import { realErasurePorts } from "./erase-ports";

/** Solicitudes sin movimiento desde hace este tiempo se reanudan (da margen a las que están en curso ahora mismo). */
export const RESUME_AFTER_SECONDS = 300;
export const RESUME_BATCH = 20;

export interface ResumeSummary {
  pending: number;
  completed: number;
  failed: number;
  /** Recuentos de lo conservado que se ha depurado por vencimiento del plazo. */
  purged: { retained_invoices: number; retained_billing: number };
}

/** Reanuda los borrados pendientes y depura lo conservado vencido. Solo devuelve recuentos y códigos, nunca identificadores. */
export async function resumePendingErasures(db: SupabaseClient, stripe: Stripe | null, ports: ErasurePorts = realErasurePorts(db, stripe)): Promise<ResumeSummary> {
  const { data, error } = await db.rpc("erase_account_list_pending", { p_min_age_seconds: RESUME_AFTER_SECONDS, p_limit: RESUME_BATCH });
  if (error) throw new Error("list_pending");
  const rows = (data ?? []) as { id: string; user_id: string }[];
  let completed = 0;
  let failed = 0;
  for (const row of rows) {
    const r = await runErasure(ports, row.user_id);
    if (r.ok) completed++;
    else failed++;
  }
  const purge = await db.rpc("purge_expired_retention");
  const purged = (purge.data ?? { retained_invoices: 0, retained_billing: 0 }) as ResumeSummary["purged"];
  return { pending: rows.length, completed, failed, purged };
}
