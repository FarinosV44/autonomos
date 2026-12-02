/**
 * Migración 20261201001600: saldo de cuenta introducido a mano (account_balances + save_account_balance) y pago de gastos
 * en trimestres ya presentados (edit_invoice), sobre las migraciones reales en PGlite.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-0000-0000-0000-0000000000a1";
const B = "bbbbbbbb-0000-0000-0000-0000000000b1";
const M = "cccccccc-0000-0000-0000-0000000000c1"; // con segundo factor verificado
const F = "ffffffff-0000-0000-0000-0000000000f1"; // con un trimestre presentado
let db: PGlite;

async function as<T>(userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const failsWith = (userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[], msg: string) => expect(as(userId, aal, sql, params)).rejects.toThrow(msg);
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const save = (u: string, cents: number | string, date: string, aal: "aal1" | "aal2" = "aal1") => as(u, aal, `select public.save_account_balance($1::bigint, $2::date)`, [cents, date]);
/** Hoy en Madrid, como lo calcula la función. */
const todayMadrid = async () => (await one<{ d: string }>(`select ((now() at time zone 'Europe/Madrid')::date)::text as d`)).d;
const shift = (iso: string, days: number) => new Date(Date.parse(iso + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);

async function insertExpense(owner: string, number: string, o: { date?: string; withholding?: boolean } = {}) {
  const wh = o.withholding ? ", withholding_rate, withholding_cents, withholding_kind" : "";
  const whv = o.withholding ? ", 15, 1500, 'profesional'" : "";
  const total = o.withholding ? 10_000 + 2_100 - 1_500 : 12_100;
  const r = await db.query<{ id: string }>(
    `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_rate, vat_cents, total_cents, status, deductibility${wh}) values ($1, 'received', $2, $3, 10000, 21, 2100, ${total}, 'confirmed', 'deductible'${whv}) returning id`,
    [owner, number, o.date ?? "2026-02-10"],
  );
  return r.rows[0].id;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, M, F]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [M]);
}, 60_000);

describe("account_balances: saldo introducido a mano", () => {
  it("guarda un saldo con fecha, lo corrige el mismo día y cada titular solo ve el suyo", async () => {
    const today = await todayMadrid();
    await save(A, 1_234_567, today);
    await save(A, 1_000_00, today); // misma fecha: corrige, no duplica
    await save(A, -50_000, shift(today, -10)); // descubierto
    await save(B, 99_900, today);
    const rows = await as<{ balance_cents: string; balance_date: string }>(A, "aal1", `select balance_cents::text, balance_date::text from public.account_balances order by balance_date desc`);
    expect(rows).toEqual([{ balance_cents: "100000", balance_date: today }, { balance_cents: "-50000", balance_date: shift(today, -10) }]);
    expect((await as<{ balance_cents: string }>(B, "aal1", `select balance_cents::text from public.account_balances`)).map((r) => r.balance_cents)).toEqual(["99900"]);
  });

  it("rechaza fechas futuras, importes fuera de rango y fechas absurdas", async () => {
    const today = await todayMadrid();
    await failsWith(A, "aal1", `select public.save_account_balance(100::bigint, $1::date)`, [shift(today, 2)], "invalid_balance_date");
    await failsWith(A, "aal1", `select public.save_account_balance(100::bigint, '1999-12-31'::date)`, [], "invalid_balance_date");
    await failsWith(A, "aal1", `select public.save_account_balance(10000000001::bigint, $1::date)`, [today], "invalid_balance");
    await failsWith(A, "aal1", `select public.save_account_balance(-10000000001::bigint, $1::date)`, [today], "invalid_balance");
    await failsWith(A, "aal1", `select public.save_account_balance(null, $1::date)`, [today], "invalid_balance");
  });

  it("el cliente no escribe directamente (ni siquiera a su nombre) y no toca el saldo de otro", async () => {
    const today = await todayMadrid();
    await expect(as(A, "aal1", `insert into public.account_balances (owner_id, balance_cents, balance_date) values ($1, 5, $2)`, [A, today])).rejects.toThrow();
    await expect(as(A, "aal1", `update public.account_balances set balance_cents = 1 where owner_id = $1`, [A])).rejects.toThrow();
    // Borrar el de otro afecta a 0 filas; borrar el propio funciona.
    await as(A, "aal1", `delete from public.account_balances where owner_id = $1`, [B]);
    expect((await as(B, "aal1", `select 1 from public.account_balances`)).length).toBe(1);
    await as(A, "aal1", `delete from public.account_balances where owner_id = $1`, [A]);
    expect((await as(A, "aal1", `select 1 from public.account_balances`)).length).toBe(0);
  });

  it("anónimo: ni lee ni guarda", async () => {
    await expect(as(null, "aal1", `select * from public.account_balances`)).rejects.toThrow();
    await expect(as(null, "aal1", `select public.save_account_balance(1::bigint, '2026-01-01'::date)`)).rejects.toThrow();
  });

  it("con segundo factor verificado exige aal2 para guardar y para leer", async () => {
    const today = await todayMadrid();
    await failsWith(M, "aal1", `select public.save_account_balance(100::bigint, $1::date)`, [today], "mfa_required");
    await save(M, 100, today, "aal2");
    expect(await as(M, "aal1", `select * from public.account_balances`)).toEqual([]);
    expect((await as(M, "aal2", `select * from public.account_balances`)).length).toBe(1);
  });

  it("conserva solo los 400 saldos más recientes", async () => {
    const today = await todayMadrid();
    await db.query(`insert into public.account_balances (owner_id, balance_cents, balance_date) select $1, g, $2::date - g from generate_series(1, 405) g`, [F, today]);
    await save(F, 7, today);
    const r = await one<{ n: number; oldest: string }>(`select count(*)::int as n, min(balance_date)::text as oldest from public.account_balances where owner_id = $1`, [F]);
    expect(r.n).toBe(400);
    expect(r.oldest).toBe(shift(today, -399));
  });

  it("al borrar el perfil se borran sus saldos", async () => {
    await db.query(`delete from public.profiles where id = $1`, [B]);
    expect((await db.query(`select 1 from public.account_balances where owner_id = $1`, [B])).rows.length).toBe(0);
  });
});

describe("edit_invoice: pagar un gasto en un trimestre ya presentado", () => {
  beforeAll(async () => {
    await db.query(`insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at, receipt_csv) values ($1, '303', 2026, '1T', 'filed', '{}', 'v', now(), now(), 'CSV')`, [F]);
  });

  it("marcar pagado o pendiente un gasto SIN retención se permite aunque su trimestre esté presentado", async () => {
    const id = await insertExpense(F, "P-1", { date: "2026-02-10" });
    await as(F, "aal1", `select public.edit_invoice($1, '{"payment_status":"pending","due_date":"2026-04-30"}')`, [id]);
    await as(F, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid","payment_date":"2026-05-02"}')`, [id]);
    expect(await one(`select payment_status, payment_date::text from public.invoices where id = $1`, [id])).toEqual({ payment_status: "paid", payment_date: "2026-05-02" });
  });

  it("pero cualquier cambio de cifras del mismo gasto sigue bloqueado", async () => {
    const id = await insertExpense(F, "P-2", { date: "2026-02-11" });
    await failsWith(F, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid","concept":"x"}')`, [id], "period_filed");
    await failsWith(F, "aal1", `select public.edit_invoice($1, '{"base_cents":1,"vat_cents":0,"total_cents":1}')`, [id], "period_filed");
  });

  it("un gasto CON retención conserva el bloqueo: su fecha de pago fija el trimestre del 111", async () => {
    const id = await insertExpense(F, "P-3", { date: "2026-02-12", withholding: true });
    await failsWith(F, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid","payment_date":"2026-05-02"}')`, [id], "period_filed");
  });

  it("un gasto CON retención aún pendiente y sin fecha de pago se puede pagar en un trimestre abierto", async () => {
    const id = await insertExpense(F, "P-4", { date: "2026-02-13", withholding: true });
    await db.query(`update public.invoices set payment_status = 'pending', payment_date = null where id = $1`, [id]);
    // Pagarlo con fecha del trimestre presentado o sin fecha (se asignaría al de la factura) sigue bloqueado.
    await failsWith(F, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid","payment_date":"2026-03-20"}')`, [id], "period_filed");
    await failsWith(F, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid"}')`, [id], "period_filed");
    // Cambiar solo el vencimiento mientras sigue pendiente, y pagarlo en un trimestre abierto, sí.
    await as(F, "aal1", `select public.edit_invoice($1, '{"due_date":"2026-05-30"}')`, [id]);
    await as(F, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid","payment_date":"2026-05-02"}')`, [id]);
    expect(await one(`select payment_status, payment_date::text from public.invoices where id = $1`, [id])).toEqual({ payment_status: "paid", payment_date: "2026-05-02" });
    // Una vez pagado (ya cuenta en el 111 del 2T) vuelve la regla general: sus cifras no cambian si ese trimestre se presenta.
  });
});
