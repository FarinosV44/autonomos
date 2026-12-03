/**
 * Migración 20261202000100 (derechos de acceso, portabilidad y supresión, #34), sobre PGlite con TODAS las migraciones reales.
 *
 * Requisitos que fijan estas pruebas:
 *  - Tras el borrado no queda NADA del titular en ninguna tabla ligada a su perfil y los demás titulares quedan intactos.
 *  - Lo que se conserva por obligación legal (facturas emitidas no borrador, registros VeriFactu con vf_hash, datos de
 *    facturación de Stripe) queda en tablas SIN clave foránea a la cuenta, sin política ni permiso para ningún cliente
 *    (ni siquiera administrador o personal) y bloqueado hasta que venza su plazo.
 *  - Las funciones del proceso solo las ejecuta service_role; el proceso es reanudable e idempotente; no se borra una
 *    cuenta de personal ni con un encargo profesional abierto; la auditoría no lleva datos personales.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { seedUserData } from "./helpers/seed-user";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"; // se borra
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"; // intacto
const C = "cccccccc-cccc-cccc-cccc-cccccccccccc"; // se borra: sin facturas ni suscripción
const S = "dddddddd-dddd-dddd-dddd-dddddddddddd"; // personal (admin)
const O = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"; // con un encargo abierto
const NIF_A = "12345678Z";
const EMAIL_A = A + "@example.test";
let db: PGlite;

async function as<T>(userId: string | null, sql: string, params: unknown[] = [], aal = "aal2"): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query("set local role " + (userId ? "authenticated" : "anon"));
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
const fails = (p: Promise<unknown>) => expect(p).rejects.toThrow();
const uuid = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");

/** Tablas con titular (owner_id / user_id / client_id) que deben quedar vacías para A tras el borrado. */
const OWNED: [string, string][] = [
  ["profiles", "id"], ["documents", "owner_id"], ["invoices", "owner_id"], ["simulations", "owner_id"], ["tax_filings", "owner_id"],
  ["reminders", "owner_id"], ["subscriptions", "user_id"], ["usage_counters", "user_id"], ["ai_connections", "user_id"], ["api_keys", "user_id"],
  ["deadline_alerts", "owner_id"], ["assistant_conversations", "owner_id"], ["assistant_messages", "owner_id"], ["user_plan_overrides", "user_id"],
  ["document_rules", "owner_id"], ["account_balances", "owner_id"], ["addon_purchases", "user_id"], ["cases", "client_id"],
  ["bank_statements", "owner_id"], ["bank_movements", "owner_id"],
];

async function seed(u: string, opts: { full: boolean }) {
  if (opts.full) await seedUserData(db, u, u === A ? NIF_A : "87654321X");
  else await db.query("update public.profiles set full_name = $2, tax_id = $3 where id = $1", [u, "Nombre " + u.slice(0, 4), "87654321X"]);
}

const count = async (table: string, col: string, id: string) => Number((await db.query<{ n: string }>(`select count(*) n from public.${table} where ${col} = $1`, [id])).rows[0].n);
const snapshot = async (id: string) => Object.fromEntries(await Promise.all(OWNED.map(async ([t, c]) => [t, await count(t, c, id)] as const)));

/** Recorre el proceso como lo hace el servidor (sin Stripe ni Storage reales). */
async function eraseAll(user: string): Promise<{ request: string; summary: Record<string, unknown> }> {
  const request = (await asService<{ erase_account_begin: string }>("select public.erase_account_begin($1)", [user]))[0].erase_account_begin;
  for (const step of ["stripe_done", "locked", "storage_done"]) await asService("select public.erase_account_progress($1, $2)", [request, step]);
  const summary = (await asService<{ erase_account_data: Record<string, unknown> }>("select public.erase_account_data($1)", [request]))[0].erase_account_data;
  return { request, summary };
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, C, S, O]) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, id + "@example.test"]);
  await db.query("insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Admin')", [S]);
  await seed(A, { full: true });
  await seed(B, { full: true });
  await seed(C, { full: false });
  await db.query("insert into public.cases (client_id, service_id, title, status) values ($1, 'declaracion', 'Renta', 'in_progress')", [O]);
}, 90_000);

describe("las funciones del proceso solo las ejecuta service_role", () => {
  const CALLS = [
    "select public.erase_account_begin('" + B + "')",
    "select public.erase_account_progress('" + uuid(1) + "', 'stripe_done')",
    "select public.erase_account_fail('" + uuid(1) + "', 'x')",
    "select public.erase_account_data('" + uuid(1) + "')",
    "select public.erase_account_finish('" + uuid(1) + "')",
    "select public.erase_account_recheck('" + uuid(1) + "')",
    "select public.erase_account_cancel('" + B + "')",
    "select public.purge_expired_retention()",
  ];
  it("ni anónimos, ni usuarios, ni administradores con segundo factor pueden llamarlas", async () => {
    for (const sql of CALLS) {
      await fails(as(null, sql));
      await fails(as(B, sql));
      await fails(as(S, sql));
    }
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.account_erasures")).rows[0].n)).toBe(0);
  });
});

describe("no se borra lo que no debe borrarse", () => {
  it("una cuenta de personal no se borra desde el flujo de usuario", async () => {
    await fails(asService("select public.erase_account_begin($1)", [S]));
  });
  it("con un encargo profesional abierto no se empieza (nada queda a medias)", async () => {
    await fails(asService("select public.erase_account_begin($1)", [O]));
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.account_erasures where user_id = $1", [O])).rows[0].n)).toBe(0);
  });
  it("un usuario inexistente se rechaza", async () => {
    await fails(asService("select public.erase_account_begin($1)", [uuid(999)]));
  });
});

describe("el proceso es reanudable e idempotente", () => {
  let request: string;
  it("begin devuelve la misma solicitud si ya hay una en curso", async () => {
    const r1 = (await asService<{ erase_account_begin: string }>("select public.erase_account_begin($1)", [A]))[0].erase_account_begin;
    const r2 = (await asService<{ erase_account_begin: string }>("select public.erase_account_begin($1)", [A]))[0].erase_account_begin;
    expect(r2).toBe(r1);
    request = r1;
  });
  it("los pasos solo avanzan y el borrado de datos exige haber borrado antes los archivos", async () => {
    await fails(asService("select public.erase_account_data($1)", [request])); // aún sin storage_done
    await asService("select public.erase_account_progress($1, 'stripe_done')", [request]);
    await asService("select public.erase_account_progress($1, 'stripe_done')", [request]); // repetir no falla
    await fails(asService("select public.erase_account_progress($1, 'nope')", [request]));
    await asService("select public.erase_account_progress($1, 'locked')", [request]);
    await asService("select public.erase_account_progress($1, 'stripe_done')", [request]); // no retrocede
    expect((await db.query<{ step: string }>("select step from public.account_erasures where id = $1", [request])).rows[0].step).toBe("locked");
    await fails(asService("select public.erase_account_data($1)", [request])); // falta storage_done
  });
  it("un fallo se anota con un código (sin texto libre) y se cuenta el intento", async () => {
    await asService("select public.erase_account_fail($1, 'stripe_unavailable')", [request]);
    const r = (await db.query<{ attempts: number; last_error: string }>("select attempts, last_error from public.account_erasures where id = $1", [request])).rows[0];
    expect(r).toEqual({ attempts: 1, last_error: "stripe_unavailable" });
    await fails(asService("select public.erase_account_fail($1, $2)", [request, "texto libre con espacios y datos personales ".repeat(5)]));
  });
  it("la lista de pendientes para reanudar incluye la solicitud", async () => {
    const rows = await asService<{ id: string; step: string }>("select * from public.erase_account_list_pending(0, 10)");
    expect(rows.map((r) => r.id)).toContain(request);
  });
});

describe("tras el borrado no queda nada del titular y los demás quedan intactos", () => {
  let request: string;
  let before: Record<string, number>;
  let summary: Record<string, unknown>;
  let beforeB: Record<string, number>;

  beforeAll(async () => {
    before = await snapshot(A);
    beforeB = await snapshot(B);
    const r = await eraseAll(A);
    request = r.request;
    summary = r.summary;
  });

  it("había datos de A en todas las tablas con titular", () => {
    for (const [t, n] of Object.entries(before)) expect(n, t).toBeGreaterThan(0);
  });

  it("no queda ninguna fila de A en ninguna tabla con titular", async () => {
    expect(Object.values(await snapshot(A)).every((n) => n === 0)).toBe(true);
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.case_messages where author_id = $1", [A])).rows[0].n)).toBe(0);
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.invoice_corrections c where not exists (select 1 from public.invoices i where i.id = c.invoice_id)")).rows[0].n)).toBe(0);
  });

  it("A, aunque su sesión siguiera viva, no ve nada en ninguna tabla (ni de otros)", async () => {
    for (const [t] of OWNED) expect(await as(A, `select 1 as x from public.${t}`), t).toEqual([]);
    expect(await as(A, "select * from public.invoice_corrections")).toEqual([]);
    expect(await as(A, "select * from public.audit_log")).toEqual([]);
  });

  it("el registro de actividad ya no apunta a A (sigue siendo de solo inserción) y el de B no cambia", async () => {
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.audit_log where client_id = $1 or actor_id = $1 or subject_id = $1::text", [A])).rows[0].n)).toBe(0);
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.audit_log where client_id = $1 and actor_id = $1", [B])).rows[0].n)).toBe(1);
    await fails(asService("select set_config('app.erasing_account', 'on', false); update public.audit_log set client_id = null"));
    await fails(asService("delete from public.audit_log"));
    await fails(db.query("update public.audit_log set action = 'x'"));
    await fails(db.query("update public.audit_log set client_id = null where client_id = $1", [B]));
  });

  it("las filas de B no han cambiado, ni siquiera las que antes se cruzaban por claves compuestas", async () => {
    expect(await snapshot(B)).toEqual(beforeB);
    expect((await as<{ number: string }>(B, "select number from public.invoices order by number")).map((r) => r.number)).toEqual(["E-1", "E-2", "E-3", "E-4", "R-1"]);
    expect((await as<{ n: number }>(B, "select count(*)::int n from public.invoice_corrections"))[0].n).toBeGreaterThan(0);
  });

  it("el resumen devuelve solo recuentos", () => {
    expect(summary).toMatchObject({ retained_invoices: 3, retained_billing: true });
    expect(JSON.stringify(summary)).not.toContain(A);
  });

  it("se conservan las facturas emitidas no borrador (y VeriFactu) y no las recibidas ni los borradores", async () => {
    const rows = (await db.query<{ id: string; invoice: { number: string; vf_hash: string | null; counterparty_name: string }; issuer_tax_id: string; retain_until: string; corrections: unknown[] }>("select * from public.retained_invoices order by invoice ->> 'number'")).rows;
    expect(rows.map((r) => r.invoice.number)).toEqual(["E-1", "E-2", "E-3"]);
    expect(rows[0].invoice.vf_hash).toBe("A".repeat(48) + A.replace(/-/g, "").slice(0, 16).toUpperCase()); // la del registro de alta (seed-user)
    expect(rows[0].invoice.counterparty_name).toBe("Cliente Uno SL");
    expect(rows.every((r) => r.issuer_tax_id === NIF_A)).toBe(true);
    // plazo: fin del sexto año natural posterior al de emisión (art. 30 CCom)
    expect(rows.every((r) => String(r.retain_until).startsWith("2033-01-01") || new Date(r.retain_until).getUTCFullYear() === 2033)).toBe(true);
    // la corrección de E-2 sobrevive dentro de la fila conservada y sin el id de quien la hizo
    const e2 = rows[1];
    expect(Array.isArray(e2.corrections) && e2.corrections.length).toBeGreaterThan(0);
    expect(JSON.stringify(e2.corrections)).not.toContain(A);
  });

  it("se conservan los datos de facturación de Stripe y las compras de paquetes, sin la nota interna", async () => {
    const r = (await db.query<{ stripe_customer_id: string; subscription: Record<string, unknown>; addon_purchases: { stripe_checkout_session_id: string }[]; retain_until: string }>("select * from public.retained_billing")).rows;
    expect(r).toHaveLength(1);
    expect(r[0].stripe_customer_id).toBe("cus_aaaa");
    expect(r[0].addon_purchases[0].stripe_checkout_session_id).toBe("cs_aaaa");
    expect(JSON.stringify(r[0])).not.toContain("nota interna");
  });

  it("lo conservado está desvinculado de la cuenta: sin clave foránea hacia auth ni perfiles", async () => {
    const fks = (await db.query<{ t: string }>(
      `select c.conrelid::regclass::text t from pg_constraint c where c.contype = 'f' and c.conrelid::regclass::text in ('retained_invoices', 'retained_billing', 'account_erasures')`,
    )).rows;
    expect(fks).toEqual([]);
  });

  it("lo conservado no es accesible para ningún cliente: ni el propio titular, ni otro usuario, ni el personal con MFA", async () => {
    for (const t of ["retained_invoices", "retained_billing", "account_erasures"]) {
      for (const who of [null, A, B, S]) await fails(as(who, `select * from public.${t}`));
      for (const who of [B, S]) {
        await fails(as(who, `insert into public.${t} select * from public.${t} limit 0`));
        await fails(as(who, `delete from public.${t}`));
        await fails(as(who, `update public.${t} set erased_at = now()`.replace("erased_at", t === "account_erasures" ? "updated_at" : "erased_at")));
      }
    }
  });

  it("lo conservado está bloqueado hasta que vence el plazo: ni service_role lo modifica ni lo borra", async () => {
    await fails(asService("delete from public.retained_invoices"));
    await fails(asService("update public.retained_invoices set invoice = '{}'::jsonb"));
    await fails(asService("truncate public.retained_invoices"));
    await fails(asService("delete from public.retained_billing"));
    await fails(asService("update public.retained_billing set stripe_customer_id = 'x'"));
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.retained_invoices")).rows[0].n)).toBe(3);
  });

  it("repetir el borrado de datos no duplica lo conservado (idempotente)", async () => {
    const again = (await asService<{ erase_account_data: Record<string, unknown> }>("select public.erase_account_data($1)", [request]))[0].erase_account_data;
    expect(again).toMatchObject({ retained_invoices: 3 });
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.retained_invoices")).rows[0].n)).toBe(3);
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.retained_billing")).rows[0].n)).toBe(1);
  });

  it("el usuario de auth se puede borrar después (nada lo bloquea) y lo conservado sigue ahí", async () => {
    await db.query("delete from auth.users where id = $1", [A]);
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.retained_invoices")).rows[0].n)).toBe(3);
  });

  it("al terminar, la solicitud se desvincula del titular y la auditoría no lleva datos personales", async () => {
    await asService("select public.erase_account_finish($1)", [request]);
    await asService("select public.erase_account_finish($1)", [request]); // repetir no falla ni duplica
    const r = (await db.query<{ status: string; user_id: string | null; completed_at: string | null }>("select status, user_id, completed_at from public.account_erasures where id = $1", [request])).rows[0];
    expect(r.status).toBe("completed");
    expect(r.user_id).toBeNull();
    expect(r.completed_at).not.toBeNull();
    const audit = (await db.query<Record<string, unknown>>("select * from public.audit_log where action = 'account.erased'")).rows;
    expect(audit).toHaveLength(1);
    const text = JSON.stringify(audit) + JSON.stringify((await db.query("select * from public.account_erasures where id = $1", [request])).rows);
    for (const secret of [A, EMAIL_A, NIF_A, "cus_aaaa", "sub_aaaa", "Cliente Uno", "Nombre aaaa"]) expect(text, secret).not.toContain(secret);
    expect(audit[0]).toMatchObject({ actor_kind: "system", client_id: null, actor_id: null });
  });

  it("no se puede finalizar sin haber borrado los datos", async () => {
    const r = (await asService<{ erase_account_begin: string }>("select public.erase_account_begin($1)", [C]))[0].erase_account_begin;
    await fails(asService("select public.erase_account_finish($1)", [r]));
  });
});

describe("cuenta sin facturas ni suscripción", () => {
  it("se borra sin conservar nada y sin error", async () => {
    const before = (await db.query<{ n: string }>("select count(*) n from public.retained_invoices")).rows[0].n;
    const { summary } = await eraseAll(C);
    expect(summary).toMatchObject({ retained_invoices: 0, retained_billing: false });
    expect((await db.query<{ n: string }>("select count(*) n from public.retained_invoices")).rows[0].n).toBe(before);
    expect(await count("profiles", "id", C)).toBe(0);
  });
});

describe("el plazo de conservación", () => {
  it("lo vencido se puede depurar con la función dedicada y lo vigente no", async () => {
    // Se caduca A MANO una fila (como propietario, saltando el bloqueo) para probar la depuración.
    await db.exec("alter table public.retained_invoices disable trigger user");
    await db.query("update public.retained_invoices set retain_until = date '2020-01-01' where invoice ->> 'number' = 'E-3'");
    await db.exec("alter table public.retained_invoices enable trigger user");
    await fails(asService("delete from public.retained_invoices where invoice ->> 'number' = 'E-1'"));
    const r = (await asService<{ purge_expired_retention: { retained_invoices: number } }>("select public.purge_expired_retention()"))[0].purge_expired_retention;
    expect(r.retained_invoices).toBe(1);
    expect(Number((await db.query<{ n: string }>("select count(*) n from public.retained_invoices")).rows[0].n)).toBe(2);
  });
});

describe("eventos tardíos de Stripe: la discrepancia de un cliente borrado", () => {
  it("se puede anotar sin ejecución de conciliación y con el tipo erased_customer; otros tipos desconocidos siguen rechazados", async () => {
    await asService(
      "insert into public.billing_discrepancies (stripe_customer_id, stripe_subscription_id, kind, detail) values ('cus_gone', 'sub_1', 'erased_customer', '{\"event\":\"subscription_alive\"}')",
    );
    const row = (await db.query<{ run_id: string | null; status: string; user_id: string | null }>("select run_id, status, user_id from public.billing_discrepancies where kind = 'erased_customer'")).rows[0];
    expect(row).toEqual({ run_id: null, status: "open", user_id: null });
    await fails(asService("insert into public.billing_discrepancies (stripe_customer_id, kind) values ('cus_x', 'inventado')"));
    // ningún cliente (ni el titular, ni personal con MFA) lo lee: solo service_role
    await fails(as(B, "select * from public.billing_discrepancies"));
  });
});
