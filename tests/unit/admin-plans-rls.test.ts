/**
 * Migración 20261201001200 (planes y excepciones configurables desde /admin/planes/) sobre PGlite.
 * Lo esencial: ni anónimos, ni clientes, ni un admin con MFA desde el navegador ejecutan las funciones del backoffice; solo
 * service_role, y solo para un admin activo; cada escritura deja su fila de auditoría (sin el texto de la nota); plan_config no se
 * lee desde el cliente; el titular lee SU excepción pero no la nota interna; los límites inválidos se rechazan.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "11111111-1111-1111-1111-111111111111"; // cliente
const B = "22222222-2222-2222-2222-222222222222"; // otro cliente
const ADMIN = "44444444-4444-4444-4444-444444444444";
const SUPPORT = "55555555-5555-5555-5555-555555555555"; // personal sin rol admin
const MFA = "66666666-6666-6666-6666-666666666666"; // cliente con factor verificado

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

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const [id, email] of [[A, "ana@example.test"], [B, "berta@example.test"], [ADMIN, "admin@example.test"], [SUPPORT, "soporte@example.test"], [MFA, "mfa@example.test"]]) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email]);
  }
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [MFA]);
  await db.query(`insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Admin'), ($2, 'support', 'Soporte')`, [ADMIN, SUPPORT]);
}, 60_000);

const SET_PLAN = (limits = `'{"storageMb": 4096, "savedSimulations": null}'::jsonb`) =>
  `select public.admin_set_plan_config('${ADMIN}', 'admin@example.test', 'digital', 1190, null, ${limits})`;

describe("funciones de /admin/planes: solo service_role", () => {
  const calls = [
    `select public.admin_list_plan_config()`,
    SET_PLAN(),
    `select public.admin_reset_plan_config('${ADMIN}', 'a@b.c', 'digital')`,
    `select * from public.admin_list_user_overrides()`,
    `select public.admin_set_user_override('${ADMIN}', 'a@b.c', 'ana@example.test', 'pro', '{}'::jsonb, false, null, null, null, null)`,
    `select public.admin_delete_user_override('${ADMIN}', 'a@b.c', '${A}')`,
  ];
  it("ni anónimos, ni clientes, ni un admin con MFA desde el navegador pueden ejecutarlas", async () => {
    for (const who of [null, A, ADMIN] as const) for (const sql of calls) await expect(as(who, "aal2", sql)).rejects.toThrow(/permission denied/);
  });

  it("un personal sin rol admin no escribe aunque llegue con service_role", async () => {
    await expect(asService(`select public.admin_set_plan_config('${SUPPORT}', 's@e.t', 'digital', 1, 1, '{}'::jsonb)`)).rejects.toThrow(/permission denied/);
    await expect(asService(`select public.admin_set_plan_config('${A}', 'a@e.t', 'digital', 1, 1, '{}'::jsonb)`)).rejects.toThrow(/permission denied/);
  });
});

describe("configuración de planes", () => {
  it("el admin guarda precio y límites; queda en la auditoría en la misma transacción", async () => {
    await asService(SET_PLAN());
    const list = (await asService<{ admin_list_plan_config: { plan_id: string; monthly_cents: number; yearly_cents: number | null; limits: Record<string, unknown> }[] }>(`select public.admin_list_plan_config()`))[0].admin_list_plan_config;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ plan_id: "digital", monthly_cents: 1190, yearly_cents: null, limits: { storageMb: 4096, savedSimulations: null } });
    const audit = await db.query<{ action: string; target_id: string; admin_email: string; meta: { monthly_cents: number } }>(`select action, target_id, admin_email, meta from public.admin_audit_log where action = 'plan.config_set'`);
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({ target_id: "digital", admin_email: "admin@example.test", meta: { monthly_cents: 1190 } });
  });

  it("rechaza límites desconocidos, negativos, decimales o planes inexistentes (nada se guarda)", async () => {
    for (const bad of [`'{"otro": 1}'`, `'{"storageMb": -1}'`, `'{"storageMb": 1.5}'`, `'{"aiDocumentsPerMonth": null}'`, `'{"mcpPrivate": 1}'`, `'[1]'`]) {
      await expect(asService(SET_PLAN(`${bad}::jsonb`)), bad).rejects.toThrow();
    }
    await expect(asService(`select public.admin_set_plan_config('${ADMIN}', 'a@e.t', 'oro', 1, 1, '{}'::jsonb)`)).rejects.toThrow(/plan no válido/);
    const n = await db.query<{ n: number }>(`select count(*)::int as n from public.admin_audit_log where action = 'plan.config_set'`);
    expect(n.rows[0].n).toBe(1);
  });

  it("el cliente no lee plan_config (solo service_role) y restablecer la borra con su auditoría", async () => {
    await expect(as(A, "aal1", `select * from public.plan_config`)).rejects.toThrow(/permission denied/);
    await expect(as(null, "aal1", `select * from public.plan_config`)).rejects.toThrow(/permission denied/);
    expect((await asService<{ admin_reset_plan_config: boolean }>(`select public.admin_reset_plan_config('${ADMIN}', 'admin@example.test', 'digital')`))[0].admin_reset_plan_config).toBe(true);
    expect(await db.query(`select 1 from public.plan_config`)).toMatchObject({ rows: [] });
    expect((await db.query(`select 1 from public.admin_audit_log where action = 'plan.config_reset'`)).rows).toHaveLength(1);
  });
});

describe("excepciones por usuario", () => {
  it("el admin concede un plan y marca fundador; la auditoría no lleva el texto de la nota", async () => {
    const r = await asService<{ admin_set_user_override: string }>(
      `select public.admin_set_user_override('${ADMIN}', 'admin@example.test', ' ANA@example.test ', 'pro', '{"mcpPrivate": true}'::jsonb, true, 790, 7900, 'Acuerdo con Ana por el piloto', '2027-06-30T00:00:00Z')`,
    );
    expect(r[0].admin_set_user_override).toBe(A);
    const audit = await db.query<{ meta: Record<string, unknown> }>(`select meta from public.admin_audit_log where action = 'plan.override_set'`);
    expect(audit.rows).toHaveLength(1);
    expect(JSON.stringify(audit.rows[0].meta)).not.toContain("Acuerdo con Ana");
    expect(audit.rows[0].meta).toMatchObject({ plan_override: "pro", founder: true, locked_monthly: 790, note_chars: 29 });
  });

  it("el titular lee SU fila pero no la nota interna; otro usuario no la ve", async () => {
    const own = await as<{ plan_override: string; founder: boolean; locked_monthly_cents: number }>(A, "aal1", `select plan_override, founder, locked_monthly_cents from public.user_plan_overrides where user_id = '${A}'`);
    expect(own).toEqual([{ plan_override: "pro", founder: true, locked_monthly_cents: 790 }]);
    await expect(as(A, "aal1", `select note from public.user_plan_overrides`)).rejects.toThrow(/permission denied/);
    await expect(as(A, "aal1", `select updated_by from public.user_plan_overrides`)).rejects.toThrow(/permission denied/);
    expect(await as(B, "aal1", `select 1 from public.user_plan_overrides`)).toEqual([]);
    expect(await as(null, "aal1", `select 1 from public.user_plan_overrides`).catch(() => "denegado")).toBe("denegado");
  });

  it("el cliente no puede escribir su propia excepción (ni concederse un plan)", async () => {
    await expect(as(A, "aal1", `update public.user_plan_overrides set plan_override = 'profesional' where user_id = '${A}'`)).rejects.toThrow(/permission denied/);
    await expect(as(B, "aal1", `insert into public.user_plan_overrides (user_id, plan_override) values ('${B}', 'pro')`)).rejects.toThrow(/permission denied/);
  });

  it("con segundo factor activado, un JWT aal1 no lee ni su propia excepción", async () => {
    await asService(`select public.admin_set_user_override('${ADMIN}', 'a@e.t', 'mfa@example.test', 'digital', '{}'::jsonb, false, null, null, null, null)`);
    expect(await as(MFA, "aal1", `select 1 from public.user_plan_overrides`)).toEqual([]);
    expect(await as(MFA, "aal2", `select 1 from public.user_plan_overrides`)).toHaveLength(1);
  });

  it("una cuenta inexistente o un plan inválido se rechazan", async () => {
    await expect(asService(`select public.admin_set_user_override('${ADMIN}', 'a@e.t', 'nadie@example.test', 'pro', '{}'::jsonb, false, null, null, null, null)`)).rejects.toThrow(/usuario no encontrado/);
    await expect(asService(`select public.admin_set_user_override('${ADMIN}', 'a@e.t', 'ana@example.test', 'oro', '{}'::jsonb, false, null, null, null, null)`)).rejects.toThrow(/plan no válido/);
  });

  it("listar devuelve el correo y la nota al backoffice; borrar deja auditoría", async () => {
    const rows = await asService<{ email: string; note: string | null; founder: boolean }>(`select email, note, founder from public.admin_list_user_overrides() order by email`);
    expect(rows.find((r) => r.email === "ana@example.test")).toMatchObject({ note: "Acuerdo con Ana por el piloto", founder: true });
    expect((await asService<{ admin_delete_user_override: boolean }>(`select public.admin_delete_user_override('${ADMIN}', 'a@e.t', '${A}')`))[0].admin_delete_user_override).toBe(true);
    expect((await db.query(`select 1 from public.user_plan_overrides where user_id = '${A}'`)).rows).toHaveLength(0);
    expect((await db.query(`select 1 from public.admin_audit_log where action = 'plan.override_deleted'`)).rows).toHaveLength(1);
  });
});
