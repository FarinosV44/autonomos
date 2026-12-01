import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPlan, PRICING_APPROVED, type PlanId } from "@/content/pricing";
import { madridMonthStartIso } from "@/lib/madrid-date";
import { limitReached, loadEntitlements } from "./entitlements";

/**
 * Topes de uso por plan que el SERVIDOR hace cumplir: simulaciones guardadas, operaciones manuales al mes y almacenamiento.
 * Se aplican solo con los cobros abiertos (PRICING_APPROVED); con ellos cerrados todo queda abierto. El tope sale de
 * `loadEntitlements` (código + /admin/planes/ + excepción del usuario). El del asistente lo aplica su propia cuota
 * mensual (src/server/assistant) con los valores del código.
 */
export type LimitCheck = { ok: true } | { ok: false; limit: number; used: number; plan: PlanId; message: string };

const OK: LimitCheck = { ok: true };

/**
 * Estas comprobaciones dan un mensaje amable ANTES de intentar el alta; la que manda es la de la base de datos (disparadores de la
 * migración 20261201001200, que cubren también la carrera entre dos altas a la vez y las llamadas directas a la API de Supabase).
 * Si el alta falla con uno de ellos, `planLimitMessage` lo traduce.
 */
export function planLimitMessage(error: { message?: string } | null | undefined): string | null {
  const m = error?.message ?? "";
  if (m.includes("plan_limit:manual_operations")) return "Has llegado al límite de operaciones manuales de tu plan este mes. Pasa a Digital para registrar sin límite.";
  if (m.includes("plan_limit:simulations")) return "Has llegado al límite de simulaciones guardadas de tu plan. Borra alguna o cambia de plan para guardar más.";
  if (m.includes("plan_limit:storage")) return "Has llegado al almacenamiento de tu plan. Borra documentos o cambia de plan.";
  if (m.includes("plan_limit:ai_documents")) return "Has llegado al límite de documentos leídos con IA de tu plan. Se renueva el mes que viene o al cambiar de plan.";
  return null;
}

export async function checkSavedSimulations(supabase: SupabaseClient, userId: string, enforced: boolean = PRICING_APPROVED): Promise<LimitCheck> {
  if (!enforced) return OK;
  const ent = await loadEntitlements(supabase, userId, enforced);
  const limit = ent.limits.savedSimulations;
  if (limit === null) return OK;
  const { count, error } = await supabase.from("simulations").select("id", { count: "exact", head: true }).eq("owner_id", userId);
  // Sin poder contar no se bloquea: el tope duro (100) lo pone la base de datos.
  if (error || count === null) return OK;
  if (!limitReached(limit, count)) return OK;
  return { ok: false, limit, used: count, plan: ent.plan, message: `Tu plan ${getPlan(ent.plan).name} permite ${limit} simulaciones guardadas. Borra alguna o cambia de plan para guardar más.` };
}

export async function checkManualOperations(supabase: SupabaseClient, userId: string, enforced: boolean = PRICING_APPROVED): Promise<LimitCheck> {
  if (!enforced) return OK;
  const ent = await loadEntitlements(supabase, userId, enforced);
  const limit = ent.limits.manualOperationsPerMonth;
  if (limit === null) return OK;
  const { count, error } = await supabase.from("invoices").select("id", { count: "exact", head: true }).eq("owner_id", userId).gte("created_at", madridMonthStartIso());
  if (error || count === null) return OK;
  if (!limitReached(limit, count)) return OK;
  return { ok: false, limit, used: count, plan: ent.plan, message: `Tu plan ${getPlan(ent.plan).name} permite ${limit} operaciones manuales al mes. Pasa a Digital para registrar sin límite.` };
}

/** Bytes que ocupan los documentos del usuario. */
export async function storageUsedBytes(supabase: SupabaseClient, userId: string): Promise<number | null> {
  const { data, error } = await supabase.from("documents").select("size_bytes").eq("owner_id", userId).limit(10_000);
  if (error || !data) return null;
  return data.reduce((a, r) => a + (typeof r.size_bytes === "number" ? r.size_bytes : 0), 0);
}

export async function checkStorage(supabase: SupabaseClient, userId: string, incomingBytes: number, enforced: boolean = PRICING_APPROVED): Promise<LimitCheck> {
  if (!enforced) return OK;
  const ent = await loadEntitlements(supabase, userId, enforced);
  const limitBytes = ent.limits.storageMb * 1024 * 1024;
  const used = await storageUsedBytes(supabase, userId);
  if (used === null) return OK;
  if (used + incomingBytes <= limitBytes) return OK;
  return { ok: false, limit: ent.limits.storageMb, used: Math.round(used / (1024 * 1024)), plan: ent.plan, message: `Has llegado al almacenamiento de tu plan ${getPlan(ent.plan).name}. Borra documentos o cambia de plan.` };
}
