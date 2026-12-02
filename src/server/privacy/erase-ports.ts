import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { releaseScheduleOf } from "@/server/billing/schedule";
import type { ErasurePorts } from "./erase";

const BUCKET = "documents";
/** Bloqueo de acceso: ~100 años (el valor lo entiende Auth como duración). */
const BAN = "876000h";
const LIST_PAGE = 1000;
const REMOVE_CHUNK = 100;
const MAX_ROUNDS = 200;
const MAX_DEPTH = 8;
/** Estados de Stripe en los que una suscripción ya no cobra ni puede volver a hacerlo. */
const TERMINATED = new Set<string>(["canceled", "incomplete_expired"]);

const isMissing = (e: unknown) => {
  const x = e as { code?: string; statusCode?: number; status?: number } | null;
  return x?.code === "resource_missing" || x?.statusCode === 404 || x?.status === 404;
};
/** Una sesión de Checkout que ya no está abierta no se puede caducar: no es un fallo. */
const isNotExpirable = (e: unknown) => isMissing(e) || (e as { type?: string } | null)?.type === "StripeInvalidRequestError";
const isUserGone = (e: { status?: number; code?: string } | null | undefined) => e?.status === 404 || e?.code === "user_not_found";

type Bucket = ReturnType<SupabaseClient["storage"]["from"]>;

/**
 * Borra todo lo que cuelga de `prefix`, también en subcarpetas (los «directorios» de Storage son virtuales: llevan id null y
 * desaparecen cuando se vacían). Repite hasta que el listado sale vacío; falla si no lo consigue (no se da por borrado lo que no lo está).
 */
async function removeTree(bucket: Bucket, prefix: string, depth: number): Promise<void> {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { data, error } = await bucket.list(prefix, { limit: LIST_PAGE });
    if (error) throw new Error("storage");
    const entries = (data ?? []).filter((o) => o.name && o.name !== "." && o.name !== ".." && !o.name.includes("/"));
    if (entries.length === 0) return;
    const files = entries.filter((o) => o.id).map((o) => `${prefix}/${o.name}`);
    const folders = entries.filter((o) => !o.id).map((o) => `${prefix}/${o.name}`);
    for (let i = 0; i < files.length; i += REMOVE_CHUNK) {
      const { error: rmErr } = await bucket.remove(files.slice(i, i + REMOVE_CHUNK));
      if (rmErr) throw new Error("storage");
    }
    if (folders.length > 0 && depth >= MAX_DEPTH) throw new Error("storage");
    for (const folder of folders) await removeTree(bucket, folder, depth + 1);
  }
  throw new Error("storage");
}

/** Puertos reales del proceso de borrado: service_role (Supabase) y Stripe. Nunca se usan desde código de cliente. */
export function realErasurePorts(db: SupabaseClient, stripe: Stripe | null): ErasurePorts {
  return {
    rpc: async (name, args) => {
      const r = await db.rpc(name, args);
      return { data: r.data, error: r.error ? { message: r.error.message } : null };
    },
    async stepOf(request) {
      const { data } = await db.from("account_erasures").select("step").eq("id", request).maybeSingle();
      return (data?.step as string | undefined) ?? null;
    },
    async stripeCustomerOf(userId) {
      const { data, error } = await db.from("subscriptions").select("stripe_customer_id").eq("user_id", userId).maybeSingle();
      if (error) throw new Error("subscriptions");
      return (data?.stripe_customer_id as string | null | undefined) ?? null;
    },
    stripeConfigured: () => stripe !== null,
    async closeCustomerBilling(customerId) {
      if (!stripe) throw new Error("stripe_unavailable");
      let expired = 0;
      let canceled = 0;
      // 1) Checkout abiertos primero: nadie puede completar una contratación mientras se cancela lo demás.
      for await (const cs of stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 100 })) {
        try {
          await stripe.checkout.sessions.expire(cs.id);
          expired++;
        } catch (e) {
          if (!isNotExpirable(e)) throw e;
        }
      }
      // 2) TODAS las suscripciones no terminadas del cliente (no solo la guardada en nuestra base). Se vuelve a listar hasta que no
      //    quede ninguna viva (una contratación que se completó entre medias).
      for (let pass = 0; pass < 3; pass++) {
        let live = 0;
        for await (const sub of stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 })) {
          if (TERMINATED.has(sub.status)) continue;
          live++;
          // Una suscripción gobernada por un calendario (bajada programada) no se cancela sin liberarlo antes.
          if (sub.schedule) await releaseScheduleOf(stripe, sub.id, Math.floor(Date.now() / 1000));
          try {
            // De inmediato, sin prorrateo ni factura final: la cuenta deja de existir, no hay nada que seguir cobrando.
            await stripe.subscriptions.cancel(sub.id, { prorate: false, invoice_now: false, cancellation_details: { comment: "account_erasure" } });
            canceled++;
          } catch (e) {
            if (!isMissing(e)) throw e;
          }
        }
        if (live === 0) return { canceled, expired };
      }
      throw new Error("stripe_still_live");
    },
    async markSubscriptionCanceled(userId) {
      const { error } = await db.from("subscriptions").update({ status: "canceled", cancel_at_period_end: false }).eq("user_id", userId);
      if (error) throw new Error("subscriptions");
    },
    async lockUser(userId) {
      const { error } = await db.auth.admin.updateUserById(userId, { ban_duration: BAN });
      if (error && !isUserGone(error)) throw new Error("lock");
    },
    async unlockUser(userId) {
      const { error } = await db.auth.admin.updateUserById(userId, { ban_duration: "none" });
      if (error && !isUserGone(error)) throw new Error("unlock");
    },
    async removeStoredFiles(userId) {
      await removeTree(db.storage.from(BUCKET), userId, 0);
    },
    async deleteAuthUser(userId) {
      const { error } = await db.auth.admin.deleteUser(userId);
      if (error && !isUserGone(error)) throw new Error("auth_delete");
    },
    log: (event, detail) => console.error("[" + event + "]", JSON.stringify(detail)),
  };
}
