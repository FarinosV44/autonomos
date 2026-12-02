/**
 * Migración 20261201001500 (conciliación, fundadores y paquetes adicionales) sobre PGlite: acceso (solo service_role escribe, el titular
 * lee sus compras, MFA exigido), idempotencia del pago, orden de gasto (cuota del plan, luego créditos que antes caducan), reembolso,
 * caducidad, funciones del backoffice con su auditoría y una sola conciliación en curso.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const ADMIN = "44444444-4444-4444-4444-444444444444";
const MFA = "66666666-6666-6666-6666-666666666666";
let db: PGlite;

async function as<T>(userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "service_role" })]);
    await tx.query(`set local role service_role`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const consume = async (user: string, limit: number, period = "2026-12") => (await asService<{ r: number }>(`select public.document_consume_ocr('${user}', ${limit}, '${period}') as r`))[0].r;
const refund = (user: string, period = "2026-12") => asService(`select public.document_refund_ocr('${user}', '${period}')`);
const counter = async (user: string, period = "2026-12") => Number((await db.query<{ value: string }>(`select value from public.usage_counters where user_id = $1 and period = $2 and metric = 'ocr_docs'`, [user, period])).rows[0]?.value ?? 0);
const credits = async (user: string) => Number((await db.query<{ n: string }>(`select coalesce(sum(remaining), 0) as n from public.addon_purchases where user_id = $1 and status = 'active'`, [user])).rows[0].n);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const [id, email] of [[A, "ana@example.test"], [B, "berta@example.test"], [ADMIN, "admin@example.test"], [MFA, "mfa@example.test"]]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [MFA]);
  await db.query(`insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Admin')`, [ADMIN]);
}, 60_000);

describe("acceso", () => {
  it("las tablas de conciliación y el catálogo no tienen acceso de cliente", async () => {
    for (const t of ["billing_reconciliation_runs", "billing_discrepancies", "addon_packs"]) {
      await expect(as(A, "aal2", `select * from public.${t}`), t).rejects.toThrow(/permission denied/);
      await expect(as(null, "aal1", `select * from public.${t}`), t).rejects.toThrow(/permission denied/);
    }
    await expect(as(A, "aal1", `insert into public.addon_packs (id, label, quantity, price_cents) values ('mio', 'x', 1, 1)`)).rejects.toThrow(/permission denied/);
  });

  it("todas las tablas nuevas llevan la política restrictiva de segundo factor", async () => {
    const r = await db.query<{ tablename: string }>(`select tablename from pg_policies where schemaname = 'public' and policyname = 'mfa_required' and permissive = 'RESTRICTIVE' and tablename in ('billing_reconciliation_runs','billing_discrepancies','addon_packs','addon_purchases') order by 1`);
    expect(r.rows.map((x) => x.tablename)).toEqual(["addon_packs", "addon_purchases", "billing_discrepancies", "billing_reconciliation_runs"]);
  });

  it("el titular lee SUS compras (sin el pago de Stripe) y no puede escribirlas ni concederse créditos", async () => {
    await asService(`select public.grant_addon_purchase('${A}', 'scans_25', 'cs_acceso_a', 'pi_acceso_a')`);
    await asService(`select public.grant_addon_purchase('${B}', 'scans_25', 'cs_acceso_b', 'pi_acceso_b')`);
    const own = await as<{ user_id: string; remaining: number }>(A, "aal1", `select user_id, remaining from public.addon_purchases`);
    expect(own.map((r) => r.user_id)).toEqual([A]);
    await expect(as(A, "aal1", `select stripe_checkout_session_id from public.addon_purchases`)).rejects.toThrow(/permission denied/);
    await expect(as(A, "aal1", `select stripe_payment_intent_id from public.addon_purchases`)).rejects.toThrow(/permission denied/);
    await expect(as(A, "aal1", `update public.addon_purchases set remaining = 1000 where user_id = '${A}'`)).rejects.toThrow(/permission denied/);
    await expect(as(A, "aal1", `insert into public.addon_purchases (user_id, pack_id, metric, quantity, remaining, stripe_checkout_session_id) values ('${A}', 'scans_25', 'ai_documents', 5, 5, 'cs_x')`)).rejects.toThrow(/permission denied/);
  });

  it("con segundo factor activado, un JWT aal1 no lee ni sus compras", async () => {
    await asService(`select public.grant_addon_purchase('${MFA}', 'scans_25', 'cs_mfa', null)`);
    expect(await as(MFA, "aal1", `select 1 from public.addon_purchases`)).toEqual([]);
    expect(await as(MFA, "aal2", `select 1 from public.addon_purchases`)).toHaveLength(1);
  });

  it("las funciones de pago, gasto y backoffice solo las ejecuta service_role", async () => {
    const calls = [
      `select public.grant_addon_purchase('${A}', 'scans_25', 'cs_z', null)`,
      `select public.revoke_addon_purchase('pi_z')`,
      `select * from public.addon_credits('${A}', 'ai_documents')`,
      `select public.document_consume_ocr('${A}', 5, '2026-12')`,
      `select public.document_refund_ocr('${A}', '2026-12')`,
      `select public.admin_set_plan_founder('${ADMIN}', 'a@e.t', 'digital', 690, null, null)`,
      `select public.admin_set_addon_pack('${ADMIN}', 'a@e.t', 'x_1', 'x', 1, 1, null, false)`,
      `select public.admin_list_addon_packs()`,
      `select * from public.admin_list_addon_purchases()`,
    ];
    for (const who of [null, A, ADMIN] as const) for (const sql of calls) await expect(as(who, "aal2", sql), sql).rejects.toThrow(/permission denied/);
  });
});

describe("compra de un paquete", () => {
  it("el paquete propuesto existe, desactivado y con su regla de caducidad", async () => {
    const r = await db.query<{ active: boolean; quantity: number; validity_days: number }>(`select active, quantity, validity_days from public.addon_packs where id = 'scans_25'`);
    expect(r.rows[0]).toEqual({ active: false, quantity: 25, validity_days: 365 });
  });

  it("el pago concede los créditos UNA vez por sesión y caducan según la regla", async () => {
    const first = (await asService<{ id: string | null }>(`select public.grant_addon_purchase('${A}', 'scans_25', 'cs_dup', 'pi_dup') as id`))[0].id;
    const again = (await asService<{ id: string | null }>(`select public.grant_addon_purchase('${A}', 'scans_25', 'cs_dup', 'pi_dup') as id`))[0].id;
    expect(first).toBeTruthy();
    expect(again).toBeNull();
    const rows = await db.query<{ quantity: number; remaining: number; days: number }>(`select quantity, remaining, round(extract(epoch from (expires_at - purchased_at)) / 86400)::int as days from public.addon_purchases where stripe_checkout_session_id = 'cs_dup'`);
    expect(rows.rows).toEqual([{ quantity: 25, remaining: 25, days: 365 }]);
    await expect(asService(`select public.grant_addon_purchase('${A}', 'no_existe', 'cs_n', null)`)).rejects.toThrow(/paquete no encontrado/);
  });

  it("un paquete sin validez no caduca", async () => {
    await asService(`select public.admin_set_addon_pack('${ADMIN}', 'admin@example.test', 'perpetuo', 'Sin caducidad', 10, 300, null, true)`);
    await asService(`select public.grant_addon_purchase('${B}', 'perpetuo', 'cs_perp', null)`);
    expect((await db.query<{ expires_at: string | null }>(`select expires_at from public.addon_purchases where stripe_checkout_session_id = 'cs_perp'`)).rows[0].expires_at).toBeNull();
  });
});

describe("gasto de la cuota", () => {
  const C = "77777777-7777-7777-7777-777777777777";
  beforeAll(async () => {
    await db.query(`insert into auth.users (id, email) values ($1, 'cata@example.test')`, [C]);
    // Dos paquetes: el que caduca antes se gasta primero; uno caducado no cuenta.
    await db.query(
      `insert into public.addon_purchases (user_id, pack_id, metric, quantity, remaining, purchased_at, expires_at, stripe_checkout_session_id) values
       ($1, 'scans_25', 'ai_documents', 2, 2, now() - interval '10 days', now() + interval '60 days', 'cs_c_tarde'),
       ($1, 'scans_25', 'ai_documents', 1, 1, now() - interval '20 days', now() + interval '10 days', 'cs_c_pronto'),
       ($1, 'scans_25', 'ai_documents', 5, 5, now() - interval '400 days', now() - interval '35 days', 'cs_c_caducado')`,
      [C],
    );
  });

  it("primero la cuota del plan, igual que antes", async () => {
    expect(await consume(C, 2)).toBe(1);
    expect(await consume(C, 2)).toBe(0);
    expect(await counter(C)).toBe(2);
    expect(await credits(C)).toBe(8); // nada de paquetes gastado todavía (5 son de uno caducado)
  });

  it("agotada la cuota, gasta los paquetes que antes caducan y devuelve los créditos que quedan", async () => {
    expect(await consume(C, 2)).toBe(2); // quedan 3 vigentes: 1 + 2 → gasta 1 del que caduca pronto; quedan 2 + 5 caducados
    const pronto = (await db.query<{ remaining: number }>(`select remaining from public.addon_purchases where stripe_checkout_session_id = 'cs_c_pronto'`)).rows[0].remaining;
    expect(pronto).toBe(0);
    expect(await consume(C, 2)).toBe(1);
    expect(await consume(C, 2)).toBe(0);
    expect(await consume(C, 2)).toBe(-1); // los 5 del paquete caducado no cuentan
    expect(await counter(C)).toBe(2); // el contador del plan no pasa de su límite
  });

  it("con límite 0 (sin cuota de plan) también se gastan los créditos", async () => {
    const D = "88888888-8888-8888-8888-888888888888";
    await db.query(`insert into auth.users (id, email) values ($1, 'dani@example.test')`, [D]);
    expect(await consume(D, 0)).toBe(-1);
    await asService(`select public.grant_addon_purchase('${D}', 'scans_25', 'cs_d', null)`);
    expect(await consume(D, 0)).toBe(24);
  });

  it("devolver una lectura que no terminó bien vuelve al paquete si el último gasto salió de él (y nunca pasa de lo comprado)", async () => {
    const E = "99999999-9999-9999-9999-999999999999";
    await db.query(`insert into auth.users (id, email) values ($1, 'eva@example.test')`, [E]);
    await asService(`select public.grant_addon_purchase('${E}', 'scans_25', 'cs_e', null)`);
    expect(await consume(E, 1)).toBe(0); // cuota del plan
    expect(await consume(E, 1)).toBe(24); // paquete
    await refund(E);
    expect(await credits(E)).toBe(25);
    expect(await counter(E)).toBe(1);
    await refund(E); // ya no hay gasto reciente de paquete: devuelve la del plan
    expect(await counter(E)).toBe(0);
    await refund(E);
    expect(await counter(E)).toBe(0); // nunca baja de cero
    expect(await credits(E)).toBe(25);
  });

  it("un reembolso total retira los créditos que quedaban", async () => {
    const F = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    await db.query(`insert into auth.users (id, email) values ($1, 'fer@example.test')`, [F]);
    await asService(`select public.grant_addon_purchase('${F}', 'scans_25', 'cs_f', 'pi_f')`);
    expect(await consume(F, 0)).toBe(24);
    expect((await asService<{ r: boolean }>(`select public.revoke_addon_purchase('pi_f') as r`))[0].r).toBe(true);
    expect(await credits(F)).toBe(0);
    expect(await consume(F, 0)).toBe(-1);
    expect((await asService<{ r: boolean }>(`select public.revoke_addon_purchase('pi_f') as r`))[0].r).toBe(false);
  });

  it("créditos vigentes: suma y primera caducidad", async () => {
    const r = await asService<{ remaining: string; next_expiry: string | null }>(`select * from public.addon_credits('${C}', 'ai_documents')`);
    expect(Number(r[0].remaining)).toBe(0);
  });
});

describe("fundadores en plan_config", () => {
  it("el admin fija precio y fecha; no toca el precio ni los límites y queda auditado", async () => {
    await asService(`select public.admin_set_plan_config('${ADMIN}', 'admin@example.test', 'digital', 1190, 11900, '{"storageMb": 4096}'::jsonb)`);
    await asService(`select public.admin_set_plan_founder('${ADMIN}', 'admin@example.test', 'digital', 690, 6900, '2027-03-31T22:59:59Z')`);
    const list = (await asService<{ r: { plan_id: string; monthly_cents: number; limits: Record<string, number>; founder_monthly_cents: number; founder_yearly_cents: number; founder_until: string }[] }>(`select public.admin_list_plan_config() as r`))[0].r;
    expect(list.find((p) => p.plan_id === "digital")).toMatchObject({ monthly_cents: 1190, limits: { storageMb: 4096 }, founder_monthly_cents: 690, founder_yearly_cents: 6900 });
    const audit = await db.query<{ target_id: string; meta: Record<string, unknown> }>(`select target_id, meta from public.admin_audit_log where action = 'plan.founder_set'`);
    expect(audit.rows[0]).toMatchObject({ target_id: "digital", meta: { founder_monthly_cents: 690, founder_yearly_cents: 6900 } });
  });

  it("crea la fila del plan si no existía y rechaza planes sin autoservicio o precios absurdos", async () => {
    await asService(`select public.admin_set_plan_founder('${ADMIN}', 'a@e.t', 'pro', 1490, null, null)`);
    expect((await db.query<{ founder_monthly_cents: number; monthly_cents: number | null }>(`select founder_monthly_cents, monthly_cents from public.plan_config where plan_id = 'pro'`)).rows[0]).toEqual({ founder_monthly_cents: 1490, monthly_cents: null });
    await expect(asService(`select public.admin_set_plan_founder('${ADMIN}', 'a@e.t', 'profesional', 1, 1, null)`)).rejects.toThrow(/plan no válido/);
    await expect(asService(`select public.admin_set_plan_founder('${ADMIN}', 'a@e.t', 'pro', -1, null, null)`)).rejects.toThrow(/precio no válido/);
    await expect(asService(`select public.admin_set_plan_founder('${A}', 'a@e.t', 'pro', 1, null, null)`)).rejects.toThrow(/permission denied/);
  });
});

describe("catálogo de paquetes del backoffice", () => {
  it("alta, cambio, validación y compras listadas con el correo", async () => {
    await asService(`select public.admin_set_addon_pack('${ADMIN}', 'admin@example.test', 'scans_100', '100 lecturas', 100, 1490, 365, true)`);
    const packs = (await asService<{ r: { id: string; active: boolean; price_cents: number }[] }>(`select public.admin_list_addon_packs() as r`))[0].r;
    expect(packs.find((p) => p.id === "scans_100")).toMatchObject({ active: true, price_cents: 1490 });
    for (const bad of [`'Mal Id', 'x', 1, 1, null, false`, `'ok_id', '', 1, 1, null, false`, `'ok_id', 'x', 0, 1, null, false`, `'ok_id', 'x', 1, 0, null, false`, `'ok_id', 'x', 1, 1, 0, false`]) {
      await expect(asService(`select public.admin_set_addon_pack('${ADMIN}', 'a@e.t', ${bad})`), bad).rejects.toThrow();
    }
    expect((await db.query(`select 1 from public.admin_audit_log where action = 'addon.pack_set'`)).rows.length).toBeGreaterThanOrEqual(2);
    const purchases = await asService<{ email: string; pack_id: string }>(`select email, pack_id from public.admin_list_addon_purchases() where pack_id = 'perpetuo'`);
    expect(purchases).toEqual([{ email: "berta@example.test", pack_id: "perpetuo" }]);
  });

  it("no se puede vender un identificador de paquete que no existe en el catálogo ni cantidades fuera de rango", async () => {
    await expect(db.query(`insert into public.addon_purchases (user_id, pack_id, metric, quantity, remaining, stripe_checkout_session_id) values ('${A}', 'fantasma', 'ai_documents', 1, 1, 'cs_fant')`)).rejects.toThrow();
    await expect(db.query(`insert into public.addon_purchases (user_id, pack_id, metric, quantity, remaining, stripe_checkout_session_id) values ('${A}', 'scans_25', 'ai_documents', 1, 2, 'cs_over')`)).rejects.toThrow();
  });
});

describe("conciliación y suscripciones", () => {
  it("solo hay una conciliación «en curso» a la vez", async () => {
    await db.query(`insert into public.billing_reconciliation_runs (trigger) values ('cron')`);
    await expect(db.query(`insert into public.billing_reconciliation_runs (trigger) values ('admin')`)).rejects.toThrow(/duplicate|unique/i);
    await db.query(`update public.billing_reconciliation_runs set status = 'ok', finished_at = now() where status = 'running'`);
    await db.query(`insert into public.billing_reconciliation_runs (trigger) values ('admin')`);
  });

  it("el informe valida el tipo de desajuste y el tamaño del detalle", async () => {
    const run = (await db.query<{ id: string }>(`select id from public.billing_reconciliation_runs limit 1`)).rows[0].id;
    await expect(db.query(`insert into public.billing_discrepancies (run_id, kind) values ($1, 'raro')`, [run])).rejects.toThrow();
    await db.query(`insert into public.billing_discrepancies (run_id, kind, detail) values ($1, 'state_mismatch', '{"fields":[{"field":"plan"}]}')`, [run]);
  });

  it("subscriptions guarda el cambio programado y el titular lo lee", async () => {
    await db.query(`insert into public.subscriptions (user_id, plan, status, stripe_customer_id, pending_plan, pending_interval, pending_change_at, billing_interval) values ($1, 'pro', 'active', 'cus_sql', 'digital', 'month', now() + interval '10 days', 'month')`, [A]);
    const r = await as<{ pending_plan: string }>(A, "aal1", `select pending_plan from public.subscriptions`);
    expect(r).toEqual([{ pending_plan: "digital" }]);
    await expect(db.query(`update public.subscriptions set pending_plan = 'gratis' where user_id = $1`, [A])).rejects.toThrow();
    await expect(as(A, "aal1", `update public.subscriptions set pending_plan = null where user_id = '${A}'`)).rejects.toThrow(/permission denied/);
  });
});
