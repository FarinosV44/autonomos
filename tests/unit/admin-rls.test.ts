/**
 * Backoffice /admin: pruebas de la migración 20261201000000 sobre PGlite.
 * Lo esencial: un cliente (ni siquiera un admin con MFA) puede leer el registro de accesos ni ejecutar
 * las lecturas transversales; nadie se concede el rol; las funciones devuelven lo que deben y nada fiscal.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const C = "33333333-3333-3333-3333-333333333333";
const ADMIN = "44444444-4444-4444-4444-444444444444";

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
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) {
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  }
  const users: [string, string, string][] = [
    [A, "ana@example.test", "2026-11-01T10:00:00.123456Z"],
    [B, "berta@example.test", "2026-11-10T10:00:00.123456Z"],
    [C, "carlos@example.test", "2026-11-20T10:00:00.123456Z"],
    [ADMIN, "admin@example.test", "2026-10-01T10:00:00Z"],
  ];
  for (const [id, email, at] of users) await db.query(`insert into auth.users (id, email, created_at, last_sign_in_at) values ($1, $2, $3, $3)`, [id, email, at]);
  // El trigger crea los perfiles con created_at = now(): se fijan las fechas para que el orden sea determinista.
  for (const [id, , at] of users) await db.query(`update public.profiles set created_at = $2 where id = $1`, [id, at]);
  await db.query(`update public.profiles set full_name = 'Ana Pérez' where id = $1`, [A]);
  await db.query(`insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Admin de prueba')`, [ADMIN]);
  await db.query(`insert into public.subscriptions (user_id, plan, status, updated_at) values ($1, 'digital', 'active', '2026-11-12T00:00:00Z'), ($2, 'pro', 'canceled', '2026-11-13T00:00:00Z')`, [A, B]);
  await db.query(
    `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status, counterparty_tax_id) values ($1, 'issued', 'A-1', '2026-02-01', 100000, 21000, 121000, 'confirmed', 'B12345678'), ($1, 'issued', 'A-2', '2026-03-01', 1, 0, 1, 'draft', null)`,
    [A],
  );
}, 60_000);

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("admin_audit_log", () => {
  it("ni un usuario ni un admin con MFA ni un anónimo la leen o escriben", async () => {
    await asService(`insert into public.admin_audit_log (admin_id, action, path) values ($1, 'overview.view', '/admin/')`, [ADMIN]);
    for (const who of [A, ADMIN, null] as const) {
      await expect(as(who, "aal2", `select * from public.admin_audit_log`)).rejects.toThrow();
      await expect(as(who, "aal2", `insert into public.admin_audit_log (admin_id, action) values ($1, 'x')`, [ADMIN])).rejects.toThrow();
    }
  });

  it("solo inserción, también para service_role", async () => {
    await expect(asService(`update public.admin_audit_log set action = 'nada'`)).rejects.toThrow();
    await expect(asService(`delete from public.admin_audit_log`)).rejects.toThrow();
    await expect(asService(`truncate public.admin_audit_log`)).rejects.toThrow();
    await expect(db.query(`delete from public.admin_audit_log`)).rejects.toThrow(/append-only/);
  });

  it("valida la acción y limita el tamaño de los metadatos", async () => {
    await expect(asService(`insert into public.admin_audit_log (admin_id, action) values ($1, 'No Válida; drop')`, [ADMIN])).rejects.toThrow();
    await expect(asService(`insert into public.admin_audit_log (admin_id, action, meta) values ($1, 'x.y', $2)`, [ADMIN, JSON.stringify({ a: "x".repeat(3000) })])).rejects.toThrow();
  });
});

describe("el rol de admin no se autoconcede", () => {
  it("un cliente no puede insertarse ni modificarse en staff", async () => {
    await expect(as(A, "aal2", `insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'yo')`, [A])).rejects.toThrow();
    await expect(as(ADMIN, "aal2", `update public.staff set role = 'support' where user_id = $1`, [ADMIN])).rejects.toThrow();
  });

  it("un cliente solo puede leer su propia fila de staff (ninguna)", async () => {
    expect(await as(A, "aal2", `select * from public.staff`)).toEqual([]);
  });
});

describe("lecturas transversales: solo service_role", () => {
  const calls = [
    `select public.admin_overview()`,
    `select * from public.admin_list_users()`,
    `select public.admin_user_detail('${A}')`,
    `select * from public.admin_list_subscriptions()`,
  ];
  for (const sql of calls) {
    it(`${sql.slice(0, 48)}… denegada a anon, cliente y admin con MFA`, async () => {
      for (const who of [null, A, ADMIN] as const) await expect(as(who, "aal2", sql)).rejects.toThrow(/permission denied/);
    });
  }

  it("la comprobación interna también falla con otro rol aunque tuviera EXECUTE", async () => {
    await expect(db.query(`select public.admin_overview()`)).rejects.toThrow(/permission denied/);
  });
});

describe("admin_overview", () => {
  it("cuenta usuarios, altas, planes efectivos y facturas", async () => {
    const [{ admin_overview: o }] = await asService<{ admin_overview: Record<string, unknown> }>(`select public.admin_overview()`);
    expect(o.users_total).toBe(4);
    // Plan efectivo: B tiene 'pro' pero cancelada, cuenta como gratuita.
    expect(o.users_by_plan).toEqual({ free: 3, digital: 1 });
    expect(o.invoices_total).toBe(2);
    expect(o.invoices_confirmed).toBe(1);
    expect(o.subscriptions_by_status).toEqual(expect.arrayContaining([{ plan: "digital", status: "active", n: 1 }, { plan: "pro", status: "canceled", n: 1 }]));
  });
});

describe("admin_list_users", () => {
  it("ordena por alta descendente y cuenta facturas por usuario", async () => {
    const rows = await asService<{ id: string; invoices: number; plan: string; email: string }>(`select * from public.admin_list_users()`);
    expect(ids(rows)).toEqual([C, B, A, ADMIN]);
    expect(rows.find((r) => r.id === A)).toMatchObject({ invoices: 2, plan: "digital", email: "ana@example.test" });
    expect(rows.find((r) => r.id === B)?.plan).toBe("free");
  });

  it("filtra por plan efectivo y busca por correo, nombre o uuid sin tratar comodines", async () => {
    expect(ids(await asService(`select * from public.admin_list_users(null, 'digital')`))).toEqual([A]);
    expect(ids(await asService(`select * from public.admin_list_users(null, 'free')`))).toEqual([C, B, ADMIN]);
    expect(ids(await asService(`select * from public.admin_list_users('BERTA')`))).toEqual([B]);
    expect(ids(await asService(`select * from public.admin_list_users('pérez')`))).toEqual([A]);
    expect(ids(await asService(`select * from public.admin_list_users($1)`, [C]))).toEqual([C]);
    expect(await asService(`select * from public.admin_list_users('%')`)).toEqual([]);
    expect(await asService(`select * from public.admin_list_users('_')`)).toEqual([]);
  });

  it("pagina por clave sin repetir ni saltar filas, con la clave tal cual (microsegundos)", async () => {
    const seen: string[] = [];
    let after: { created_at: string; id: string } | null = null;
    for (let i = 0; i < 4; i++) {
      const page: { id: string; created_at: string }[] = after
        ? await asService(`select id, created_at::text as created_at from public.admin_list_users(null, null, $1, $2, 1)`, [after.created_at, after.id])
        : await asService(`select id, created_at::text as created_at from public.admin_list_users(null, null, null, null, 1)`);
      if (page.length === 0) break;
      seen.push(page[0].id);
      after = page[0];
    }
    expect(seen).toEqual([C, B, A, ADMIN]);
  });

  it("rechaza un plan desconocido", async () => {
    await expect(asService(`select * from public.admin_list_users(null, 'gold')`)).rejects.toThrow();
  });
});

describe("admin_user_detail", () => {
  it("devuelve metadatos y contadores, nunca datos fiscales", async () => {
    const [{ admin_user_detail: d }] = await asService<{ admin_user_detail: Record<string, unknown> }>(`select public.admin_user_detail($1)`, [A]);
    expect(d).toMatchObject({ id: A, email: "ana@example.test", invoices_total: 2, invoices_confirmed: 1, invoices_draft: 1, documents_total: 0 });
    expect(d.subscription).toMatchObject({ plan: "digital", status: "active" });
    const text = JSON.stringify(d);
    expect(text).not.toContain("B12345678");
    expect(d).not.toHaveProperty("tax_id");
    expect(d).not.toHaveProperty("total_cents");
  });

  it("un usuario inexistente da null", async () => {
    const [{ admin_user_detail: d }] = await asService<{ admin_user_detail: unknown }>(`select public.admin_user_detail('99999999-9999-9999-9999-999999999999')`);
    expect(d).toBeNull();
  });
});

describe("admin_list_subscriptions", () => {
  it("lista por actualización descendente y filtra por estado", async () => {
    const all = await asService<{ user_id: string }>(`select * from public.admin_list_subscriptions()`);
    expect(all.map((r) => r.user_id)).toEqual([B, A]);
    const canceled = await asService<{ user_id: string; has_stripe: boolean }>(`select * from public.admin_list_subscriptions('canceled')`);
    expect(canceled.map((r) => r.user_id)).toEqual([B]);
    expect(canceled[0].has_stripe).toBe(false);
    await expect(asService(`select * from public.admin_list_subscriptions('x')`)).rejects.toThrow();
  });
});
