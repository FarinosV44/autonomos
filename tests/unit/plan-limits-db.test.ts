/**
 * Límites de plan aplicados EN LA BASE DE DATOS (migración 20261201001200): operaciones manuales al mes, simulaciones guardadas y
 * almacenamiento. Solo actúan con el interruptor billing_config.enforce_limits; leen plan + plan_config + excepción; y el tamaño
 * de un documento sale de storage.objects, no de lo que declare el cliente.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { PLANS } from "@/content/pricing";

const root = path.resolve(import.meta.dirname, "../..");
const ADMIN = "44444444-4444-4444-4444-444444444444";
const FREE = "a1111111-1111-1111-1111-111111111111";
const GRANTED = "a2222222-2222-2222-2222-222222222222"; // plan Digital concedido por excepción
const BOOSTED = "a3333333-3333-3333-3333-333333333333"; // gratuito con límite propio de 22 operaciones
const DOCS = "a4444444-4444-4444-4444-444444444444";
const PAID = "a5555555-5555-5555-5555-555555555555"; // Digital de pago

let db: PGlite;

async function as<T>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, aal: "aal1", role: "authenticated" })]);
    await tx.query(`set local role authenticated`);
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

let seq = 0;
const invoice = (user: string) => as(user, `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status) values ($1, 'issued', $2, '2026-02-01', 100, 21, 121, 'draft')`, [user, `N-${++seq}`]);
const simulation = (user: string) =>
  asService(`insert into public.simulations (owner_id, tool_id, input, result, calculation_id, ruleset_version) values ($1, 'calculadora-iva', '{}'::jsonb, '{}'::jsonb, $2, 'r1')`, [user, `c-${++seq}`]);
const doc = (user: string, mb: number, name = `${++seq}`) =>
  // El alta de documentos la hace el servidor (migración 20261201001400): service_role, con el disparador de almacenamiento igual.
  asService(`insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x.pdf', 'application/pdf', $3, $4)`, [user, `${user}/${name}.pdf`, Math.round(mb * 1024 * 1024), `sha-${name}`]);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const [id, email] of [[ADMIN, "admin@example.test"], [FREE, "free@example.test"], [GRANTED, "granted@example.test"], [BOOSTED, "boosted@example.test"], [DOCS, "docs@example.test"], [PAID, "paid@example.test"]]) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email]);
  }
  await db.query(`insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Admin')`, [ADMIN]);
  await db.query(`insert into public.subscriptions (user_id, plan, status) values ($1, 'digital', 'active')`, [PAID]);
  await asService(`select public.admin_set_user_override('${ADMIN}', 'a@e.t', 'granted@example.test', 'digital', '{}'::jsonb, false, null, null, null, null)`);
  await asService(`select public.admin_set_user_override('${ADMIN}', 'a@e.t', 'boosted@example.test', null, '{"manualOperationsPerMonth": 22}'::jsonb, false, null, null, null, null)`);
}, 60_000);

describe("límites por defecto en SQL = los del código", () => {
  it("plan_default_limits coincide con PLANS (si no, hay que tocar los dos)", async () => {
    for (const p of PLANS) {
      const r = (await db.query<{ l: Record<string, unknown> }>(`select app_private.plan_default_limits($1) as l`, [p.id])).rows;
      expect(r[0].l, p.id).toEqual(p.limits);
    }
  });
});

describe("con el interruptor apagado no se limita nada", () => {
  it("22 operaciones, 6 simulaciones y 150 MB pasan", async () => {
    expect((await asService<{ admin_get_billing_enforcement: boolean }>(`select public.admin_get_billing_enforcement()`))[0].admin_get_billing_enforcement).toBe(false);
    for (let i = 0; i < 22; i++) await invoice(FREE);
    for (let i = 0; i < 6; i++) await simulation(FREE);
    for (let i = 0; i < 7; i++) await doc(DOCS, 20);
  });
});

describe("con el interruptor encendido", () => {
  beforeAll(async () => {
    await asService(`select public.admin_set_billing_enforcement('${ADMIN}', 'admin@example.test', true)`);
    // Una alta de otro mes no cuenta: se parte de cero para estos casos.
    await db.query(`delete from public.invoices where owner_id = '${FREE}'`);
    await db.query(`delete from public.simulations where owner_id = '${FREE}'`);
    await db.query(`delete from public.documents where owner_id = '${DOCS}'`);
  });

  it("el cambio del interruptor queda en la auditoría y solo lo hace un admin", async () => {
    expect((await db.query(`select 1 from public.admin_audit_log where action = 'plan.enforcement_set'`)).rows).toHaveLength(1);
    await expect(asService(`select public.admin_set_billing_enforcement('${FREE}', 'x@e.t', false)`)).rejects.toThrow(/permission denied/);
    await expect(as(FREE, `select public.admin_set_billing_enforcement('${ADMIN}', 'x@e.t', false)`)).rejects.toThrow(/permission denied/);
    await expect(as(FREE, `select * from public.billing_config`)).rejects.toThrow(/permission denied/);
  });

  it("operaciones manuales: gratis 20 al mes; la 21.ª falla; las de otro mes no cuentan", async () => {
    await db.query(`insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status, created_at) values ('${FREE}', 'issued', 'OLD', '2026-01-01', 1, 0, 1, 'draft', now() - interval '40 days')`);
    for (let i = 0; i < 20; i++) await invoice(FREE);
    await expect(invoice(FREE)).rejects.toThrow(/plan_limit:manual_operations/);
  });

  it("un plan Digital (de pago o concedido) no tiene tope; un límite propio de 22 se respeta", async () => {
    for (let i = 0; i < 22; i++) await invoice(GRANTED);
    for (let i = 0; i < 22; i++) await invoice(PAID);
    for (let i = 0; i < 22; i++) await invoice(BOOSTED);
    await expect(invoice(BOOSTED)).rejects.toThrow(/plan_limit:manual_operations/);
  });

  it("plan_config sube el límite del plan gratuito para todos; restablecerlo vuelve a 20", async () => {
    await asService(`select public.admin_set_plan_config('${ADMIN}', 'a@e.t', 'free', null, null, '{"manualOperationsPerMonth": 21}'::jsonb)`);
    await invoice(FREE); // la 21.ª
    await expect(invoice(FREE)).rejects.toThrow(/plan_limit:manual_operations/);
    await asService(`select public.admin_reset_plan_config('${ADMIN}', 'a@e.t', 'free')`);
  });

  it("una excepción caducada no concede el plan", async () => {
    await asService(`select public.admin_set_user_override('${ADMIN}', 'a@e.t', 'free@example.test', 'digital', '{}'::jsonb, false, null, null, null, '2020-01-01T00:00:00Z')`);
    await expect(invoice(FREE)).rejects.toThrow(/plan_limit/);
    await asService(`select public.admin_delete_user_override('${ADMIN}', 'a@e.t', '${FREE}')`);
  });

  it("simulaciones guardadas: gratis 5; Digital sigue hasta su tope", async () => {
    for (let i = 0; i < 5; i++) await simulation(FREE);
    await expect(simulation(FREE)).rejects.toThrow(/plan_limit:simulations/);
    for (let i = 0; i < 7; i++) await simulation(PAID);
  });

  it("almacenamiento: gratis 100 MB; el exceso falla; Digital admite más", async () => {
    for (let i = 0; i < 5; i++) await doc(DOCS, 20);
    await expect(doc(DOCS, 1)).rejects.toThrow(/plan_limit:storage/);
    for (let i = 0; i < 6; i++) await doc(PAID, 20);
  });

  it("el tamaño de un documento sale del objeto guardado, no de lo que declare el cliente", async () => {
    await asService(`insert into storage.objects (bucket_id, name, metadata) values ('documents', '${PAID}/real.pdf', '{"size": 3145728}'::jsonb)`);
    await doc(PAID, 0.001, "real");
    const r = await db.query<{ size_bytes: number }>(`select size_bytes from public.documents where storage_path = '${PAID}/real.pdf'`);
    expect(r.rows[0].size_bytes).toBe(3145728);
  });

  it("las funciones internas no se ejecutan desde el cliente", async () => {
    for (const sql of [`select app_private.effective_limits('${FREE}')`, `select app_private.plan_default_limits('free')`, `select app_private.valid_plan_limits('{}'::jsonb)`]) {
      await expect(as(FREE, sql), sql).rejects.toThrow(/permission denied/);
    }
  });
});
