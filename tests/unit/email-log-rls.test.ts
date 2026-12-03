/**
 * Migración 20261204000100 (email_log y email_log_claim) sobre PGlite: idempotencia, límite por ventana, reintento de fallidos y
 * permisos (el titular solo lee lo suyo y con segundo factor; solo service_role reserva y anota).
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const M = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"; // con factor verificado
let db: PGlite;

async function as<T>(userId: string, aal: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, aal, role: "authenticated" })]);
    await tx.query("set local role authenticated");
    return (await tx.query<T>(sql, params)).rows;
  });
}
async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    await tx.query("set local role service_role");
    return (await tx.query<T>(sql, params)).rows;
  });
}
type Claim = { id: string; outcome: string; attempts: number; created_at: string };
const claim = (user: string, kind: string, key: string, windowS: number | null = null, quiet: string[] | null = null) =>
  asService<Claim>("select * from public.email_log_claim($1, $2, $3, $4, $5)", [user, kind, key, windowS, quiet]).then((r) => r[0]!);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, M]) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, id + "@example.test"]);
  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [M]);
}, 90_000);

describe("email_log_claim", () => {
  it("bienvenida idempotente: la segunda reserva es 'duplicate'", async () => {
    const first = await claim(A, "welcome", "welcome");
    expect(first.outcome).toBe("claimed");
    expect(first.attempts).toBe(1);
    expect((await claim(A, "welcome", "welcome")).outcome).toBe("duplicate");
    // La clave es por titular: otro titular tiene la suya.
    expect((await claim(B, "welcome", "welcome")).outcome).toBe("claimed");
  });

  it("aviso de inicio de sesión: una sesión nueva dentro de la ventana queda 'suppressed' (y registrada)", async () => {
    expect((await claim(A, "login_alert", "login:s1", 600, ["login_alert"])).outcome).toBe("claimed");
    const second = await claim(A, "login_alert", "login:s2", 600, ["login_alert"]);
    expect(second.outcome).toBe("suppressed");
    expect((await claim(A, "login_alert", "login:s2", 600, ["login_alert"])).outcome).toBe("duplicate");
    // Fuera de la ventana (se simula envejeciendo las filas), vuelve a reservar.
    await db.query("update public.email_log set created_at = now() - interval '11 minutes' where user_id = $1 and kind = 'login_alert'", [A]);
    expect((await claim(A, "login_alert", "login:s3", 600, ["login_alert"])).outcome).toBe("claimed");
  });

  it("una bienvenida reciente suprime el aviso de inicio de sesión si se pide como tipo silenciador", async () => {
    expect((await claim(B, "login_alert", "login:b1", 600, ["login_alert", "welcome"])).outcome).toBe("suppressed");
  });

  it("un intento fallido se reintenta (hasta 3), uno enviado no", async () => {
    const c = await claim(M, "password_changed", "password:x");
    await asService("update public.email_log set status = 'failed' where id = $1", [c.id]);
    const retry = await claim(M, "password_changed", "password:x");
    expect(retry).toMatchObject({ id: c.id, outcome: "claimed", attempts: 2 });
    await asService("update public.email_log set status = 'sent', provider_id = 're_1', sent_at = now() where id = $1", [c.id]);
    expect((await claim(M, "password_changed", "password:x")).outcome).toBe("duplicate");
  });

  it("devuelve la fecha de la reserva (el contenido del correo usa esa fecha en los reintentos)", async () => {
    const c = await claim(A, "mfa_enabled", "mfa_enabled:f-fecha");
    expect(Number.isFinite(Date.parse(String(c.created_at)))).toBe(true);
  });

  it("tope diario por titular y tipo, aunque cada clave sea distinta y no haya ventana", async () => {
    for (let i = 0; i < 20; i++) expect((await claim(A, "verifactu_certificate_saved", "cert:" + i)).outcome).toBe("claimed");
    expect((await claim(A, "verifactu_certificate_saved", "cert:20")).outcome).toBe("suppressed");
    // Otro tipo tiene su propio tope.
    expect((await claim(A, "verifactu_certificate_removed", "cert-rm:0")).outcome).toBe("claimed");
    // Un tope menor pedido por el servidor se respeta; uno mayor de 50 no.
    expect((await asService<Claim>("select * from public.email_log_claim($1, $2, $3, null, null, 3, 1)", [A, "mfa_disabled", "x1"]))[0]!.outcome).toBe("claimed");
    expect((await asService<Claim>("select * from public.email_log_claim($1, $2, $3, null, null, 3, 1)", [A, "mfa_disabled", "x2"]))[0]!.outcome).toBe("suppressed");
  });

  it("purga lo de más de 12 meses (al reservar y con email_log_purge, solo service_role)", async () => {
    const old = (await db.query<{ id: string }>("insert into public.email_log (user_id, kind, dedupe_key, status, created_at, updated_at) values ($1, 'login_alert', 'login:viejo', 'sent', now() - interval '13 months', now() - interval '13 months') returning id", [B])).rows[0]!.id;
    await claim(A, "login_alert", "login:purga", 600, ["login_alert"]);
    expect((await db.query("select 1 from public.email_log where id = $1", [old])).rows).toHaveLength(0);
    await db.query("insert into public.email_log (user_id, kind, dedupe_key, status, created_at) values ($1, 'welcome', 'viejo-2', 'sent', now() - interval '13 months')", [M]);
    await expect(as(A, "aal1", "select public.email_log_purge()")).rejects.toThrow();
    const r = await asService<{ email_log_purge: number }>("select public.email_log_purge()");
    expect(r[0]!.email_log_purge).toBe(1);
  });

  it("rechaza tipos desconocidos", async () => {
    await expect(claim(A, "marketing", "x")).rejects.toThrow();
  });

  it("admite los correos de acceso (migración 20261204000200) con el tope diario por titular y tipo", async () => {
    expect((await claim(A, "auth_signup", "auth_signup:1")).outcome).toBe("claimed");
    expect((await claim(A, "auth_recovery", "auth_recovery:1")).outcome).toBe("claimed");
    const capped = (key: string) =>
      asService<Claim>("select * from public.email_log_claim($1, 'auth_recovery', $2, null, null, 3, 2)", [A, key]).then((r) => r[0]!.outcome);
    expect(await capped("auth_recovery:2")).toBe("claimed");
    expect(await capped("auth_recovery:3")).toBe("suppressed");
  });
});

describe("permisos de email_log", () => {
  it("el titular lee solo lo suyo; con factor verificado, solo en aal2", async () => {
    const mine = await as<{ user_id: string }>(A, "aal1", "select user_id from public.email_log");
    expect(mine.length).toBeGreaterThan(0);
    expect(new Set(mine.map((r) => r.user_id))).toEqual(new Set([A]));
    expect(await as(M, "aal1", "select id from public.email_log")).toEqual([]);
    expect((await as(M, "aal2", "select id from public.email_log")).length).toBe(1);
  });

  it("authenticated no puede escribir ni reservar", async () => {
    await expect(as(A, "aal1", "insert into public.email_log (user_id, kind, dedupe_key) values ($1, 'welcome', 'otra')", [A])).rejects.toThrow();
    await expect(as(A, "aal1", "update public.email_log set status = 'sent'")).rejects.toThrow();
    await expect(as(A, "aal1", "delete from public.email_log")).rejects.toThrow();
    await expect(as(A, "aal1", "select * from public.email_log_claim($1, 'welcome', 'z')", [A])).rejects.toThrow();
  });

  it("service_role solo anota el resultado (no inserta a mano ni cambia el tipo)", async () => {
    await expect(asService("insert into public.email_log (user_id, kind, dedupe_key) values ($1, 'welcome', 'manual')", [A])).rejects.toThrow();
    await expect(asService("update public.email_log set kind = 'welcome'")).rejects.toThrow();
  });

  it("al borrar la cuenta se borran sus registros", async () => {
    await db.query("delete from public.profiles where id = $1", [B]);
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.email_log where user_id = $1", [B])).rows[0]!.n).toBe(0);
  });
});
