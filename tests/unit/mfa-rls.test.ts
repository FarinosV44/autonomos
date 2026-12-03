/**
 * Migración 20261201000300: el segundo factor se exige en la base de datos (política restrictiva) y la contraseña de
 * emergencia del backoffice tiene límite de intentos solo accesible para service_role. Sobre PGlite.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const MFA = "11111111-1111-1111-1111-111111111111"; // con factor verificado
const PLAIN = "22222222-2222-2222-2222-222222222222"; // sin factor
const HALF = "33333333-3333-3333-3333-333333333333"; // factor sin verificar
let db: PGlite;

async function as<T>(userId: string, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, aal, role: "authenticated" })]);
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

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [MFA, PLAIN, HALF]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified'), ($2, 'unverified')`, [MFA, HALF]);
  const inv = `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status) values ($1, 'issued', 'X-1', '2026-02-01', 100, 21, 121, 'confirmed')`;
  for (const id of [MFA, PLAIN, HALF]) await db.query(inv, [id]);
}, 60_000);

describe("segundo factor exigido en la base de datos", () => {
  it("con factor verificado y sesión aal1 no se lee ni se escribe nada propio", async () => {
    expect(await as(MFA, "aal1", `select id from public.invoices`)).toEqual([]);
    expect(await as(MFA, "aal1", `select id from public.profiles`)).toEqual([]);
    await expect(as(MFA, "aal1", `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status) values ($1, 'issued', 'X-2', '2026-02-02', 1, 0, 1, 'draft')`, [MFA])).rejects.toThrow();
    await expect(as(MFA, "aal1", `update public.profiles set full_name = 'x' where id = $1`, [MFA])).resolves.toEqual([]);
    expect((await db.query<{ full_name: string | null }>(`select full_name from public.profiles where id = $1`, [MFA])).rows[0].full_name).toBeNull();
  });

  it("con aal2 funciona con normalidad, y solo con lo propio", async () => {
    const rows = await as<{ owner_id: string }>(MFA, "aal2", `select owner_id from public.invoices`);
    expect(rows.map((r) => r.owner_id)).toEqual([MFA]);
    await as(MFA, "aal2", `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status) values ($1, 'issued', 'X-3', '2026-02-03', 1, 0, 1, 'draft')`, [MFA]);
  });

  it("quien no tiene factor, o lo tiene sin verificar, sigue con aal1", async () => {
    expect((await as(PLAIN, "aal1", `select id from public.invoices`)).length).toBe(1);
    expect((await as(HALF, "aal1", `select id from public.invoices`)).length).toBe(1);
  });

  it("cubre el resto de tablas de cliente y la API de claves", async () => {
    for (const t of ["documents", "simulations", "tax_filings", "reminders", "subscriptions", "usage_counters", "ai_connections", "api_keys", "cases", "audit_log"]) {
      expect(await as(MFA, "aal1", `select * from public.${t}`), t).toEqual([]);
    }
  });

  it("el estado de la política existe en todas las tablas esperadas", async () => {
    const r = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'public' and policyname = 'mfa_required' and permissive = 'RESTRICTIVE'`);
    expect(r.rows[0].n).toBe(35); // email_log (20261204000100) + verifactu_certificates (20261203000200) + 15 de core + deadline_alerts (20261201000400) + 3 del asistente (20261201000600) + user_plan_overrides (20261201001200) + document_rules y document_usage (20261201001300) + account_balances (20261201001600) + 4 de 20261201001500 (billing_reconciliation_runs, billing_discrepancies, addon_packs, addon_purchases) + fixed_assets (20261202000200) + bank_statements y bank_movements (20261202000500) + verifactu_chains, verifactu_records e invoice_number_sequences (20261203000100)
    const s = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'storage' and policyname = 'documents_bucket_mfa' and permissive = 'RESTRICTIVE'`);
    expect(s.rows[0].n).toBe(1);
  });

  it("service_role no se ve afectado (webhooks y tareas del servidor)", async () => {
    expect((await asService(`select id from public.invoices`)).length).toBeGreaterThanOrEqual(3);
  });

  it("mfa_ok no se puede llamar desde anon", async () => {
    await expect(db.transaction(async (tx) => {
      await tx.query(`set local role anon`);
      await tx.query(`select app_private.mfa_ok()`);
    })).rejects.toThrow();
  });
});

describe("contraseña de emergencia: límite de intentos", () => {
  const U = "44444444-4444-4444-4444-444444444444";
  const reserve = async (u = U) => (await asService<{ admin_backup_reserve: boolean }>(`select public.admin_backup_reserve($1)`, [u]))[0].admin_backup_reserve;

  it("5 intentos en 15 minutos y el sexto queda bloqueado", async () => {
    const results: boolean[] = [];
    for (let i = 0; i < 6; i++) results.push(await reserve());
    expect(results).toEqual([true, true, true, true, true, false]);
  });

  it("el bloqueo es por usuario", async () => {
    expect(await reserve("55555555-5555-5555-5555-555555555555")).toBe(true);
  });

  it("los intentos antiguos dejan de contar", async () => {
    await db.query(`update public.admin_backup_attempts set at = now() - interval '16 minutes' where user_id = $1`, [U]);
    expect(await reserve()).toBe(true);
  });

  it("al acertar se limpian los intentos", async () => {
    await asService(`select public.admin_backup_clear($1)`, [U]);
    expect((await db.query<{ n: number }>(`select count(*)::int as n from public.admin_backup_attempts where user_id = $1`, [U])).rows[0].n).toBe(0);
  });

  it("anon, clientes y admins con MFA no leen la tabla ni ejecutan las funciones", async () => {
    for (const aal of ["aal1", "aal2"] as const) {
      await expect(as(MFA, aal, `select * from public.admin_backup_attempts`)).rejects.toThrow();
      await expect(as(MFA, aal, `select public.admin_backup_reserve($1)`, [MFA])).rejects.toThrow();
      await expect(as(MFA, aal, `select public.admin_backup_clear($1)`, [MFA])).rejects.toThrow();
      await expect(as(MFA, aal, `insert into public.admin_backup_attempts (user_id) values ($1)`, [MFA])).rejects.toThrow();
    }
  });
});
