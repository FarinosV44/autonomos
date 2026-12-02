/**
 * Tras borrar una cuenta, los eventos tardíos de Stripe de su cliente (la cancelación que hemos pedido, un último pago) no
 * deben quedar como «fallidos» para siempre: su cliente consta en retained_billing y no hay a quién aplicarlos. Un cliente
 * desconocido de verdad sigue fallando (para que se vea).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { isErasedCustomer, syncSubscription } from "@/server/billing/sync";
import { FakeDb } from "./helpers/fake-supabase";

const sub = (customer: string, status = "canceled") => ({ id: "sub_1", customer, status, items: { data: [] }, cancel_at_period_end: false, cancel_at: null, schedule: null }) as unknown as Stripe.Subscription;

describe("eventos de Stripe de una cuenta borrada", () => {
  it("se ignoran si el cliente consta como conservado", async () => {
    const db = new FakeDb().seed("retained_billing", [{ former_owner_id: "u1", stripe_customer_id: "cus_gone" }]);
    await expect(syncSubscription(db as unknown as SupabaseClient, sub("cus_gone"))).resolves.toBeUndefined();
    expect(await isErasedCustomer(db as unknown as SupabaseClient, "cus_gone")).toBe(true);
    expect(await isErasedCustomer(db as unknown as SupabaseClient, "cus_otro")).toBe(false);
  });

  it("un cliente que no es de nadie sigue fallando", async () => {
    const db = new FakeDb();
    await expect(syncSubscription(db as unknown as SupabaseClient, sub("cus_desconocido"))).rejects.toThrow(/sin usuario vinculado/);
  });
});

/**
 * Un evento de un cliente borrado con una suscripción VIVA o un pago cobrado no se ignora en silencio: se anota una discrepancia
 * abierta (billing_discrepancies, kind erased_customer) y la suscripción viva se cancela.
 */
import { handleEvent } from "@/server/billing/events";
import { grantAddonFromSession } from "@/server/billing/addons";

const ERASED_AT = "2026-12-02T09:00:00Z";
function stripeFake(sub?: Record<string, unknown>) {
  const cancels: { id: string; params: Record<string, unknown> }[] = [];
  const s = {
    subscriptions: {
      retrieve: async (id: string) => ({ ...(sub ?? {}), id, schedule: (sub?.schedule as string | null | undefined) ?? null }),
      cancel: async (id: string, params: Record<string, unknown>) => {
        cancels.push({ id, params });
        return {};
      },
    },
    // Cliente de ESTA app (lleva app_user_id): si no está vinculado, el evento falla y se reintenta.
    customers: { retrieve: async (id: string) => ({ id, metadata: { app_user_id: "u-x" } }) },
    subscriptionSchedules: { retrieve: async (id: string) => ({ id, phases: [] }), release: async () => ({}) },
    checkout: { sessions: { listLineItems: async () => ({ data: [{ quantity: 1, price: { lookup_key: "addon_scans_25" } }] }) } },
    paymentIntents: { retrieve: async () => ({ latest_charge: { refunded: false } }) },
  };
  return { s: s as unknown as Stripe, cancels };
}
const erasedDb = () => new FakeDb().seed("retained_billing", [{ former_owner_id: "u1", stripe_customer_id: "cus_gone", erased_at: ERASED_AT }]);
const discrepancies = (db: FakeDb) => db.table("billing_discrepancies");

describe("eventos tardíos de una cuenta borrada: suscripción viva o pago cobrado", () => {
  it("una suscripción terminada (la cancelación que pedimos) se ignora sin ruido: ni discrepancia ni cancelación", async () => {
    const db = erasedDb();
    const { s, cancels } = stripeFake();
    await syncSubscription(db as unknown as SupabaseClient, sub("cus_gone", "canceled"), new Date(), s);
    await syncSubscription(db as unknown as SupabaseClient, sub("cus_gone", "incomplete_expired"), new Date(), s);
    expect(discrepancies(db)).toHaveLength(0);
    expect(cancels).toHaveLength(0);
  });

  it("una suscripción VIVA: se anota la discrepancia (sin datos personales) y se cancela de inmediato; repetir el evento no duplica", async () => {
    const db = erasedDb();
    const { s, cancels } = stripeFake();
    for (let i = 0; i < 2; i++) await syncSubscription(db as unknown as SupabaseClient, sub("cus_gone", "active"), new Date(), s);
    expect(discrepancies(db)).toHaveLength(1);
    expect(discrepancies(db)[0]).toMatchObject({ kind: "erased_customer", stripe_customer_id: "cus_gone", stripe_subscription_id: "sub_1", user_id: null });
    expect(discrepancies(db)[0].detail).toEqual({ event: "subscription_alive", status: "active", ref: "sub_1" });
    expect(cancels).toHaveLength(2); // cancelar es idempotente: cada entrega lo intenta
    expect(cancels[0].params).toMatchObject({ prorate: false, invoice_now: false });
    expect(db.table("subscriptions")).toHaveLength(0); // no se recrea nada local
  });

  it("sin cliente de Stripe para cancelar: la discrepancia consta y el evento FALLA (se reintenta, no se pierde)", async () => {
    const db = erasedDb();
    await expect(syncSubscription(db as unknown as SupabaseClient, sub("cus_gone", "past_due"), new Date())).rejects.toThrow(/sin cliente de Stripe/);
    expect(discrepancies(db)).toHaveLength(1);
  });

  it("el evento customer.subscription.updated de un cliente borrado pasa por lo mismo (releyendo Stripe)", async () => {
    const db = erasedDb();
    const { s, cancels } = stripeFake({ customer: "cus_gone", status: "active", items: { data: [] }, cancel_at_period_end: false, cancel_at: null });
    await handleEvent({ stripe: s, db: db as unknown as SupabaseClient }, { type: "customer.subscription.updated", id: "evt_1", data: { object: { id: "sub_9", customer: "cus_gone" } } } as unknown as Stripe.Event);
    expect(cancels.map((c) => c.id)).toEqual(["sub_9"]);
    expect(discrepancies(db)).toHaveLength(1);
  });

  it("un pago de paquete de un cliente borrado: no concede nada, pero queda como discrepancia (hay un cobro sin cuenta)", async () => {
    const db = erasedDb();
    const { s } = stripeFake();
    const session = { id: "cs_paid", customer: "cus_gone", payment_intent: "pi_1" } as unknown as Stripe.Checkout.Session;
    for (let i = 0; i < 2; i++) await grantAddonFromSession({ stripe: s, db: db as unknown as SupabaseClient }, session);
    expect(discrepancies(db)).toHaveLength(1);
    expect(discrepancies(db)[0]).toMatchObject({ kind: "erased_customer", stripe_customer_id: "cus_gone" });
    expect(discrepancies(db)[0].detail).toMatchObject({ event: "addon_paid_after_erasure", ref: "cs_paid" });
    expect(db.table("addon_purchases")).toHaveLength(0);
  });

  it("una factura cobrada DESPUÉS del borrado se anota; una cobrada antes (evento reprocesado tarde) no", async () => {
    const inv = (id: string, paidAt: string) => ({ type: "invoice.paid", id: "evt_" + id, data: { object: { id, customer: "cus_gone", amount_paid: 990, status_transitions: { paid_at: Math.floor(Date.parse(paidAt) / 1000) } } } }) as unknown as Stripe.Event;
    const db = erasedDb();
    const { s } = stripeFake();
    await handleEvent({ stripe: s, db: db as unknown as SupabaseClient }, inv("in_old", "2026-12-01T10:00:00Z"));
    expect(discrepancies(db)).toHaveLength(0);
    await handleEvent({ stripe: s, db: db as unknown as SupabaseClient }, inv("in_new", "2026-12-02T09:30:00Z"));
    expect(discrepancies(db)).toHaveLength(1);
    expect(discrepancies(db)[0].detail).toMatchObject({ event: "invoice_paid_after_erasure", ref: "in_new" });
  });

  it("un cliente desconocido de verdad sigue fallando también con un pago de paquete", async () => {
    const db = new FakeDb();
    const { s } = stripeFake();
    await expect(grantAddonFromSession({ stripe: s, db: db as unknown as SupabaseClient }, { id: "cs_x", customer: "cus_nadie", payment_intent: null } as unknown as Stripe.Checkout.Session)).rejects.toThrow(/sin usuario vinculado/);
    expect(discrepancies(db)).toHaveLength(0);
  });
});
