/**
 * Migración 20261201000800: edición con traza, revisión de gastos, cobros, retenciones soportadas y columnas
 * reservadas (vf_*), sobre las migraciones reales en PGlite.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-0000-0000-0000-00000000000a";
const B = "bbbbbbbb-0000-0000-0000-00000000000b";
const M = "cccccccc-0000-0000-0000-00000000000c"; // con segundo factor verificado
let db: PGlite;

async function as<T>(userId: string, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, aal, role: "authenticated" })]);
    await tx.query(`set local role authenticated`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const fails = (userId: string, aal: "aal1" | "aal2", sql: string, params: unknown[] = []) => expect(as(userId, aal, sql, params)).rejects.toThrow();
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

async function insertInvoice(owner: string, v: { direction: "issued" | "received"; number: string; base?: number; status?: string; extra?: string; extraVal?: string }) {
  const base = v.base ?? 10000;
  const vat = Math.round(base * 0.21);
  const r = await db.query<{ id: string }>(
    `insert into public.invoices (owner_id, direction, series, number, issue_date, base_cents, vat_rate, vat_cents, total_cents, status${v.extra ? `, ${v.extra}` : ""})
     values ($1, $2, 'A', $3, '2026-03-10', $4, 21, $5, $6, $7${v.extraVal ? `, ${v.extraVal}` : ""}) returning id`,
    [owner, v.direction, v.number, base, vat, base + vat, v.status ?? "confirmed"],
  );
  return r.rows[0].id;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, M]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [M]);
}, 60_000);

describe("edit_invoice", () => {
  it("corrige una factura confirmada propia y deja la traza con origen «user»", async () => {
    const id = await insertInvoice(A, { direction: "issued", number: "E-1" });
    await as(A, "aal1", `select public.edit_invoice($1, $2::jsonb)`, [id, JSON.stringify({ concept: "Corregido", base_cents: 20000, vat_cents: 4200, total_cents: 24200, payment_status: "pending", due_date: "2026-04-10" })]);
    const row = await one<{ concept: string; base_cents: string; payment_status: string; due_date: string; status: string }>(`select concept, base_cents::text, payment_status, due_date::text, status from public.invoices where id = $1`, [id]);
    expect(row).toMatchObject({ concept: "Corregido", base_cents: "20000", payment_status: "pending", due_date: "2026-04-10", status: "confirmed" });
    const log = (await db.query<{ field: string; source: string; changed_by: string }>(`select field, source, changed_by from public.invoice_corrections where invoice_id = $1 order by field`, [id])).rows;
    expect(log.map((l) => l.field)).toEqual(["base_cents", "concept", "due_date", "payment_status", "total_cents", "vat_cents"]);
    expect(new Set(log.map((l) => l.source))).toEqual(new Set(["user"]));
    expect(new Set(log.map((l) => l.changed_by))).toEqual(new Set([A]));
  });

  it("un cambio parcial no toca el resto de campos", async () => {
    const id = await insertInvoice(A, { direction: "issued", number: "E-2" });
    await as(A, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid"}')`, [id]);
    const row = await one<{ number: string; base_cents: string; payment_status: string }>(`select number, base_cents::text, payment_status from public.invoices where id = $1`, [id]);
    expect(row).toEqual({ number: "E-2", base_cents: "10000", payment_status: "paid" });
  });

  it("no edita facturas de otro titular, anuladas ni campos fuera de la lista (status, direction, owner_id, vf_*)", async () => {
    const mine = await insertInvoice(A, { direction: "issued", number: "E-3" });
    await fails(B, "aal1", `select public.edit_invoice($1, '{"concept":"hack"}')`, [mine]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"status":"draft"}')`, [mine]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"direction":"received"}')`, [mine]);
    await fails(A, "aal1", `select public.edit_invoice($1, $2::jsonb)`, [mine, JSON.stringify({ owner_id: B })]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"vf_hash":"abc"}')`, [mine]);
    await db.query(`update public.invoices set status = 'void' where id = $1`, [mine]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"concept":"tarde"}')`, [mine]);
    expect((await one<{ concept: string | null }>(`select concept from public.invoices where id = $1`, [mine])).concept).toBeNull();
  });

  it("respeta las restricciones: total incoherente y número repetido fallan", async () => {
    const id = await insertInvoice(A, { direction: "issued", number: "E-4" });
    await fails(A, "aal1", `select public.edit_invoice($1, '{"total_cents": 1}')`, [id]);
    const other = await insertInvoice(A, { direction: "issued", number: "E-5" });
    await fails(A, "aal1", `select public.edit_invoice($1, '{"number":"E-4"}')`, [other]);
  });

  it("con segundo factor verificado exige aal2", async () => {
    const id = await insertInvoice(M, { direction: "issued", number: "M-1" });
    await fails(M, "aal1", `select public.edit_invoice($1, '{"concept":"x"}')`, [id]);
    await as(M, "aal2", `select public.edit_invoice($1, '{"concept":"x"}')`, [id]);
    expect((await one<{ concept: string }>(`select concept from public.invoices where id = $1`, [id])).concept).toBe("x");
  });

  it("una factura con registro encadenado (vf_hash, solo lo escribe el servidor) ya no se corrige", async () => {
    const id = await insertInvoice(A, { direction: "issued", number: "E-7" });
    await db.query(`update public.invoices set vf_hash = 'abc', vf_chain_seq = 1 where id = $1`, [id]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"concept":"tarde"}')`, [id]);
  });

  it("el acceso directo sigue bloqueado: el cliente no puede UPDATE de una confirmada ni escribir vf_*", async () => {
    const id = await insertInvoice(A, { direction: "issued", number: "E-6" });
    await fails(A, "aal1", `update public.invoices set concept = 'directo' where id = $1`, [id]);
    await fails(A, "aal1", `update public.invoices set vf_hash = 'x' where id = $1`, [id]);
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents, vf_hash) values ($1, 'issued', '2026-01-01', 1, 1, 'x')`, [A]);
  });
});

describe("review_invoices", () => {
  it("revisa gastos en bloque: confirma, rechaza y fija el porcentaje del uso mixto", async () => {
    const a = await insertInvoice(A, { direction: "received", number: "R-1", extra: "deductibility", extraVal: "'pending_review'" });
    const b = await insertInvoice(A, { direction: "received", number: "R-2", extra: "deductibility", extraVal: "'pending_review'" });
    const c = await insertInvoice(A, { direction: "received", number: "R-3", extra: "deductibility", extraVal: "'pending_review'" });
    const n = await as<{ review_invoices: number }>(
      A,
      "aal1",
      `select public.review_invoices($1::jsonb)`,
      [JSON.stringify([{ id: a, deductibility: "deductible" }, { id: b, deductibility: "not_deductible" }, { id: c, deductibility: "partial", deductible_share: 6 }])],
    );
    expect(n[0].review_invoices).toBe(3);
    const rows = (await db.query<{ number: string; deductibility: string; deductible_share: string | null }>(`select number, deductibility, deductible_share::text from public.invoices where id in ($1,$2,$3) order by number`, [a, b, c])).rows;
    expect(rows).toEqual([
      { number: "R-1", deductibility: "deductible", deductible_share: null },
      { number: "R-2", deductibility: "not_deductible", deductible_share: null },
      { number: "R-3", deductibility: "partial", deductible_share: "6.00" },
    ]);
    const log = (await db.query<{ field: string; source: string }>(`select field, source from public.invoice_corrections where invoice_id = $1`, [a])).rows;
    expect(log).toEqual([{ field: "deductibility", source: "user" }]);
  });

  it("ignora gastos de otro titular y facturas emitidas; rechaza datos inválidos y más de 200", async () => {
    const theirs = await insertInvoice(B, { direction: "received", number: "R-9", extra: "deductibility", extraVal: "'pending_review'" });
    const issued = await insertInvoice(A, { direction: "issued", number: "R-10" });
    const n = await as<{ review_invoices: number }>(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: theirs, deductibility: "deductible" }, { id: issued, deductibility: "deductible" }])]);
    expect(n[0].review_invoices).toBe(0);
    expect((await one<{ deductibility: string }>(`select deductibility from public.invoices where id = $1`, [theirs])).deductibility).toBe("pending_review");
    await fails(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: theirs, deductibility: "partial" }])]);
    await fails(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: theirs, deductibility: "partial", deductible_share: 100 }])]);
    await fails(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: theirs, deductibility: "pending_review" }])]);
    await fails(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify(Array.from({ length: 201 }, () => ({ id: theirs, deductibility: "deductible" })))]);
  });
});

describe("columnas nuevas", () => {
  it("una factura recibida con retención exige indicar el modelo; las emitidas no pueden llevar clase de retención", async () => {
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, withholding_rate, withholding_cents, total_cents, status) values ($1, 'received', '2026-02-01', 100000, 15, 15000, 85000, 'confirmed')`, [A]);
    await as(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, withholding_rate, withholding_cents, withholding_kind, total_cents, status) values ($1, 'received', '2026-02-01', 100000, 15, 15000, 'profesional', 85000, 'confirmed')`, [A]);
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, withholding_kind, total_cents, status) values ($1, 'issued', '2026-02-01', 100, 'alquiler', 100, 'confirmed')`, [A]);
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, withholding_kind, total_cents) values ($1, 'received', '2026-02-01', 100, 'otro', 100)`, [A]);
  });

  it("el vencimiento no puede ser anterior a la emisión", async () => {
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, due_date, base_cents, total_cents, status) values ($1, 'issued', '2026-02-10', '2026-02-01', 100, 100, 'confirmed')`, [A]);
  });

  it("home_office_percent: solo 0-100 y solo el propio perfil", async () => {
    await as(A, "aal1", `update public.profiles set home_office_percent = 12.5 where id = $1`, [A]);
    await fails(A, "aal1", `update public.profiles set home_office_percent = 101 where id = $1`, [A]);
    await as(B, "aal1", `update public.profiles set home_office_percent = 99 where id = $1`, [A]); // 0 filas por RLS
    expect((await one<{ p: string }>(`select home_office_percent::text as p from public.profiles where id = $1`, [A])).p).toBe("12.50");
  });
});
