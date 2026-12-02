/**
 * Puertos REALES del borrado (erase-ports.ts) con Stripe, Storage y Auth simulados:
 *  - Stripe: se cancelan TODAS las suscripciones no terminadas del cliente (no solo la guardada) y se caducan sus Checkout abiertos.
 *  - Bucket: el listado es recursivo bajo \`<uid>/\` (subcarpetas incluidas).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { realErasurePorts } from "@/server/privacy/erase-ports";
import { FakeDb } from "./helpers/fake-supabase";

const U = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

async function* iter<T>(items: T[]): AsyncGenerator<T> {
  for (const i of items) yield i;
}

function fakeStripe(over: { subs?: { id: string; status: string; schedule?: string | null }[]; checkouts?: string[]; stillLive?: boolean; expireFails?: boolean } = {}) {
  const log: string[] = [];
  const subs = (over.subs ?? []).map((s) => ({ ...s }));
  const s = {
    checkout: {
      sessions: {
        list: () => iter((over.checkouts ?? []).map((id) => ({ id }))),
        expire: async (id: string) => {
          if (over.expireFails) throw Object.assign(new Error("not open"), { type: "StripeInvalidRequestError" });
          log.push("expire:" + id);
        },
      },
    },
    subscriptions: {
      list: () => iter(subs.map((x) => ({ ...x }))),
      retrieve: async (id: string) => ({ id, schedule: subs.find((x) => x.id === id)?.schedule ?? null }),
      cancel: async (id: string, params: Record<string, unknown>) => {
        log.push("cancel:" + id + ":" + JSON.stringify(params));
        const sub = subs.find((x) => x.id === id);
        if (sub && !over.stillLive) sub.status = "canceled";
        return sub;
      },
    },
    subscriptionSchedules: {
      retrieve: async (id: string) => ({ id, phases: [] }),
      release: async (id: string) => {
        log.push("release:" + id);
      },
    },
  };
  return { s: s as unknown as Stripe, log };
}

const fakeDb = (over: Record<string, unknown> = {}) => (Object.assign(new FakeDb(), over) as unknown as SupabaseClient);

describe("Stripe: todo lo vivo del cliente", () => {
  it("cancela TODAS las suscripciones no terminadas (también las que no constan en nuestra base) y caduca los Checkout abiertos", async () => {
    const { s, log } = fakeStripe({
      subs: [
        { id: "sub_known", status: "active" },
        { id: "sub_second", status: "past_due", schedule: "sub_sched_1" },
        { id: "sub_paused", status: "paused" },
        { id: "sub_old", status: "canceled" },
        { id: "sub_exp", status: "incomplete_expired" },
      ],
      checkouts: ["cs_1", "cs_2"],
    });
    const r = await realErasurePorts(fakeDb(), s).closeCustomerBilling("cus_1");
    expect(r).toEqual({ canceled: 3, expired: 2 });
    expect(log.filter((l) => l.startsWith("cancel:")).map((l) => l.split(":")[1])).toEqual(["sub_known", "sub_second", "sub_paused"]);
    expect(log.filter((l) => l.startsWith("expire:"))).toEqual(["expire:cs_1", "expire:cs_2"]);
    expect(log).toContain("release:sub_sched_1"); // el calendario se libera antes de cancelar
    expect(log.indexOf("release:sub_sched_1")).toBeLessThan(log.findIndex((l) => l.startsWith("cancel:sub_second")));
    expect(log.find((l) => l.startsWith("cancel:sub_known"))).toContain('"prorate":false');
    expect(log.find((l) => l.startsWith("cancel:sub_known"))).toContain('"invoice_now":false');
    expect(log.findIndex((l) => l.startsWith("expire:"))).toBeLessThan(log.findIndex((l) => l.startsWith("cancel:"))); // primero los Checkout
  });

  it("es idempotente: sin nada vivo no cancela nada", async () => {
    const { s, log } = fakeStripe({ subs: [{ id: "sub_old", status: "canceled" }] });
    expect(await realErasurePorts(fakeDb(), s).closeCustomerBilling("cus_1")).toEqual({ canceled: 0, expired: 0 });
    expect(log).toEqual([]);
  });

  it("un Checkout que ya no se puede caducar no es un fallo; si tras cancelar sigue viva alguna suscripción, sí", async () => {
    const a = fakeStripe({ subs: [{ id: "sub_a", status: "active" }], checkouts: ["cs_done"], expireFails: true });
    await expect(realErasurePorts(fakeDb(), a.s).closeCustomerBilling("cus_1")).resolves.toMatchObject({ canceled: 1, expired: 0 });
    const b = fakeStripe({ subs: [{ id: "sub_b", status: "active" }], stillLive: true });
    await expect(realErasurePorts(fakeDb(), b.s).closeCustomerBilling("cus_1")).rejects.toThrow("stripe_still_live");
  });

  it("sin cliente de Stripe configurado falla (no se da por cancelado)", async () => {
    await expect(realErasurePorts(fakeDb(), null).closeCustomerBilling("cus_1")).rejects.toThrow("stripe_unavailable");
  });

  it("el cliente de Stripe sale de la suscripción local", async () => {
    const db = new FakeDb().seed("subscriptions", [{ user_id: U, stripe_customer_id: "cus_9", stripe_subscription_id: "sub_9" }]);
    expect(await realErasurePorts(db as unknown as SupabaseClient, null).stripeCustomerOf(U)).toBe("cus_9");
    expect(await realErasurePorts(new FakeDb() as unknown as SupabaseClient, null).stripeCustomerOf(U)).toBeNull();
  });
});

/** Storage en memoria: rutas planas; list devuelve archivos (con id) y «carpetas» (id null) del nivel pedido. */
function fakeStorage(paths: string[], opts: { failRemove?: boolean } = {}) {
  const files = new Set(paths);
  const removed: string[] = [];
  const api = {
    from: () => ({
      list: async (prefix: string, o?: { limit?: number }) => {
        const p = prefix + "/";
        const seen = new Map<string, { name: string; id: string | null }>();
        for (const f of files) {
          if (!f.startsWith(p)) continue;
          const rest = f.slice(p.length);
          const [head, ...tail] = rest.split("/");
          seen.set(head, tail.length === 0 ? { name: head, id: "id-" + f } : { name: head, id: null });
        }
        return { data: [...seen.values()].slice(0, o?.limit ?? 100), error: null };
      },
      remove: async (list: string[]) => {
        if (opts.failRemove) return { data: null, error: { message: "boom" } };
        for (const f of list) {
          files.delete(f);
          removed.push(f);
        }
        return { data: list, error: null };
      },
    }),
  };
  return { db: { storage: api, auth: { admin: {} } } as unknown as SupabaseClient, files, removed };
}

describe("bucket: listado recursivo bajo la carpeta del titular", () => {
  it("borra archivos de la raíz y de subcarpetas, y no toca la carpeta de otra persona", async () => {
    const other = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    const st = fakeStorage([`${U}/a.jpg`, `${U}/2026/b.pdf`, `${U}/2026/03/c.pdf`, `${U}/otro/deep/er/d.png`, `${other}/x.jpg`, `${U}x/y.jpg`]);
    await realErasurePorts(st.db, null).removeStoredFiles(U);
    expect([...st.files].sort()).toEqual([`${U}x/y.jpg`, `${other}/x.jpg`].sort());
    expect(st.removed).toHaveLength(4);
  });

  it("una carpeta vacía o inexistente no es un error, y un fallo al borrar sí lo es (no se da por borrado)", async () => {
    const empty = fakeStorage([]);
    await expect(realErasurePorts(empty.db, null).removeStoredFiles(U)).resolves.toBeUndefined();
    const bad = fakeStorage([`${U}/sub/a.jpg`], { failRemove: true });
    await expect(realErasurePorts(bad.db, null).removeStoredFiles(U)).rejects.toThrow("storage");
  });
});
