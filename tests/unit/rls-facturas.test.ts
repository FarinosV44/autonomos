/**
 * Migración 20261201000800: edición con traza, revisión de gastos, cobros, retenciones soportadas, fecha de pago,
 * IVA deducible por separado, trimestres presentados y columnas reservadas (vf_*), sobre las migraciones reales en PGlite.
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
const F = "ffffffff-0000-0000-0000-00000000000f"; // con un trimestre presentado
let db: PGlite;

async function as<T>(userId: string, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, aal, role: "authenticated" })]);
    await tx.query(`set local role authenticated`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const fails = (userId: string, aal: "aal1" | "aal2", sql: string, params: unknown[] = []) => expect(as(userId, aal, sql, params)).rejects.toThrow();
const failsWith = (userId: string, aal: "aal1" | "aal2", sql: string, params: unknown[], msg: string) => expect(as(userId, aal, sql, params)).rejects.toThrow(msg);
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

async function insertInvoice(owner: string, v: { direction: "issued" | "received"; number: string; base?: number; status?: string; date?: string; extra?: string; extraVal?: string }) {
  const base = v.base ?? 10000;
  const vat = Math.round(base * 0.21);
  const r = await db.query<{ id: string }>(
    `insert into public.invoices (owner_id, direction, series, number, issue_date, base_cents, vat_rate, vat_cents, total_cents, status${v.extra ? `, ${v.extra}` : ""})
     values ($1, $2, 'A', $3, $8, $4, 21, $5, $6, $7${v.extraVal ? `, ${v.extraVal}` : ""}) returning id`,
    [owner, v.direction, v.number, base, vat, base + vat, v.status ?? "confirmed", v.date ?? "2026-03-10"],
  );
  return r.rows[0].id;
}
const pending = { extra: "deductibility", extraVal: "'pending_review'" };

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, M, F]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [M]);
}, 60_000);

describe("edit_invoice", () => {
  it("corrige un gasto confirmado propio y deja la traza con origen «user»", async () => {
    const id = await insertInvoice(A, { direction: "received", number: "E-1" });
    await as(A, "aal1", `select public.edit_invoice($1, $2::jsonb)`, [id, JSON.stringify({ concept: "Corregido", base_cents: 20000, vat_cents: 4200, total_cents: 24200, payment_status: "pending", due_date: "2026-04-10" })]);
    const row = await one<{ concept: string; base_cents: string; payment_status: string; due_date: string; status: string }>(`select concept, base_cents::text, payment_status, due_date::text, status from public.invoices where id = $1`, [id]);
    expect(row).toMatchObject({ concept: "Corregido", base_cents: "20000", payment_status: "pending", due_date: "2026-04-10", status: "confirmed" });
    const log = (await db.query<{ field: string; source: string; changed_by: string }>(`select field, source, changed_by from public.invoice_corrections where invoice_id = $1 order by field`, [id])).rows;
    expect(log.map((l) => l.field)).toEqual(["base_cents", "concept", "due_date", "payment_status", "total_cents", "vat_cents"]);
    expect(new Set(log.map((l) => l.source))).toEqual(new Set(["user"]));
    expect(new Set(log.map((l) => l.changed_by))).toEqual(new Set([A]));
  });

  it("una factura EMITIDA confirmada solo admite cambios de cobro; lo demás exige rectificativa", async () => {
    const id = await insertInvoice(A, { direction: "issued", number: "I-1" });
    await as(A, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid","payment_date":"2026-04-02"}')`, [id]);
    await as(A, "aal1", `select public.edit_invoice($1, '{"payment_status":"pending","due_date":"2026-05-01","payment_date":null}')`, [id]);
    expect(await one(`select payment_status, due_date::text, payment_date::text from public.invoices where id = $1`, [id])).toEqual({ payment_status: "pending", due_date: "2026-05-01", payment_date: null });
    for (const patch of ['{"concept":"x"}', '{"base_cents": 5, "vat_cents": 1, "total_cents": 6}', '{"number":"I-9"}', '{"payment_status":"paid","concept":"x"}']) {
      await failsWith(A, "aal1", `select public.edit_invoice($1, $2::jsonb)`, [id, patch], "issued_requires_rectification");
    }
  });

  it("un borrador emitido sí se edita entero", async () => {
    const id = await insertInvoice(A, { direction: "issued", number: "I-D1", status: "draft" });
    await as(A, "aal1", `select public.edit_invoice($1, '{"concept":"borrador"}')`, [id]);
    expect((await one<{ concept: string }>(`select concept from public.invoices where id = $1`, [id])).concept).toBe("borrador");
  });

  it("un cambio parcial no toca el resto de campos", async () => {
    const id = await insertInvoice(A, { direction: "received", number: "E-2" });
    await as(A, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid","payment_date":"2026-03-20"}')`, [id]);
    const row = await one<{ number: string; base_cents: string; payment_status: string; payment_date: string }>(`select number, base_cents::text, payment_status, payment_date::text from public.invoices where id = $1`, [id]);
    expect(row).toEqual({ number: "E-2", base_cents: "10000", payment_status: "paid", payment_date: "2026-03-20" });
  });

  it("no edita facturas de otro titular, anuladas ni campos fuera de la lista (status, direction, owner_id, vf_*)", async () => {
    const mine = await insertInvoice(A, { direction: "received", number: "E-3" });
    await fails(B, "aal1", `select public.edit_invoice($1, '{"concept":"hack"}')`, [mine]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"status":"draft"}')`, [mine]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"direction":"issued"}')`, [mine]);
    await fails(A, "aal1", `select public.edit_invoice($1, $2::jsonb)`, [mine, JSON.stringify({ owner_id: B })]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"vf_hash":"abc"}')`, [mine]);
    await as(A, "aal1", `update public.invoices set status = 'void' where id = $1`, [mine]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"concept":"tarde"}')`, [mine]);
    expect((await one<{ concept: string | null }>(`select concept from public.invoices where id = $1`, [mine])).concept).toBeNull();
  });

  it("respeta las restricciones: total incoherente, número repetido y porcentajes fuera de rango fallan", async () => {
    const id = await insertInvoice(A, { direction: "received", number: "E-4" });
    await fails(A, "aal1", `select public.edit_invoice($1, '{"total_cents": 1}')`, [id]);
    const other = await insertInvoice(A, { direction: "received", number: "E-5" });
    await fails(A, "aal1", `select public.edit_invoice($1, '{"number":"E-4"}')`, [other]);
    // «En parte» exige porcentaje; 0, 100 y lo que se redondea a 100 quedan fuera.
    await failsWith(A, "aal1", `select public.edit_invoice($1, '{"deductibility":"partial"}')`, [id], "invalid_deductible_share");
    for (const s of ["0", "100", "99.999", "0.004", "-5"]) {
      await fails(A, "aal1", `select public.edit_invoice($1, $2::jsonb)`, [id, JSON.stringify({ deductibility: "partial", deductible_share: Number(s) })]);
    }
    await as(A, "aal1", `select public.edit_invoice($1, '{"deductibility":"partial","deductible_share":99.99}')`, [id]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"deductible_share_iva": 101}')`, [id]);
    await as(A, "aal1", `select public.edit_invoice($1, '{"deductibility":"not_deductible","deductible_share":null,"deductible_share_iva":50}')`, [id]);
    expect(await one(`select deductibility, deductible_share::text as s, deductible_share_iva::text as i from public.invoices where id = $1`, [id])).toEqual({ deductibility: "not_deductible", s: null, i: "50.00" });
  });

  it("con segundo factor verificado exige aal2", async () => {
    const id = await insertInvoice(M, { direction: "received", number: "M-1" });
    await fails(M, "aal1", `select public.edit_invoice($1, '{"concept":"x"}')`, [id]);
    await as(M, "aal2", `select public.edit_invoice($1, '{"concept":"x"}')`, [id]);
    expect((await one<{ concept: string }>(`select concept from public.invoices where id = $1`, [id])).concept).toBe("x");
  });

  it("una factura con registro encadenado (vf_hash) solo cambia datos de cobro y no se anula", async () => {
    const id = await insertInvoice(A, { direction: "issued", number: "E-7" });
    await db.query(`update public.invoices set vf_hash = 'abc', vf_chain_seq = 1 where id = $1`, [id]);
    await fails(A, "aal1", `select public.edit_invoice($1, '{"concept":"tarde"}')`, [id]);
    await as(A, "aal1", `select public.edit_invoice($1, '{"payment_status":"paid","payment_date":"2026-04-02"}')`, [id]);
    expect((await one<{ payment_status: string }>(`select payment_status from public.invoices where id = $1`, [id])).payment_status).toBe("paid");
    await fails(A, "aal1", `update public.invoices set status = 'void' where id = $1`, [id]);
    expect((await one<{ status: string }>(`select status from public.invoices where id = $1`, [id])).status).toBe("confirmed");
    // También un gasto encadenado: solo cobro.
    const rec = await insertInvoice(A, { direction: "received", number: "E-8" });
    await db.query(`update public.invoices set vf_hash = 'def' where id = $1`, [rec]);
    await failsWith(A, "aal1", `select public.edit_invoice($1, '{"concept":"x"}')`, [rec], "issued_requires_rectification");
  });

  it("un trimestre con 130, 303, 111 o 115 presentado no se corrige, ni se anula, ni se revisa", async () => {
    const inFiled = await insertInvoice(F, { direction: "received", number: "F-1", date: "2026-02-10", ...pending });
    const outside = await insertInvoice(F, { direction: "received", number: "F-2", date: "2026-05-10", ...pending });
    await db.query(`insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at, receipt_csv) values ($1, '130', 2026, '1T', 'filed', '{}', 'v', now(), now(), 'CSV')`, [F]);
    await failsWith(F, "aal1", `select public.edit_invoice($1, '{"concept":"x"}')`, [inFiled], "period_filed");
    // Mover la fecha DESDE un trimestre no presentado A uno presentado también está prohibido, y al revés.
    await failsWith(F, "aal1", `select public.edit_invoice($1, '{"issue_date":"2026-02-11"}')`, [outside], "period_filed");
    await failsWith(F, "aal1", `select public.edit_invoice($1, '{"issue_date":"2026-06-11"}')`, [inFiled], "period_filed");
    await fails(F, "aal1", `update public.invoices set status = 'void' where id = $1`, [inFiled]);
    const n = await as<{ review_invoices: number }>(F, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: inFiled, deductibility: "deductible" }, { id: outside, deductibility: "deductible" }])]);
    expect(n[0].review_invoices).toBe(1);
    expect((await one<{ deductibility: string }>(`select deductibility from public.invoices where id = $1`, [inFiled])).deductibility).toBe("pending_review");
    // El trimestre no presentado sigue siendo editable.
    await as(F, "aal1", `select public.edit_invoice($1, '{"concept":"ok"}')`, [outside]);
  });

  it("el acceso directo sigue bloqueado: el cliente no puede UPDATE de una confirmada ni escribir vf_*", async () => {
    const id = await insertInvoice(A, { direction: "issued", number: "E-6" });
    await fails(A, "aal1", `update public.invoices set concept = 'directo' where id = $1`, [id]);
    await fails(A, "aal1", `update public.invoices set vf_hash = 'x' where id = $1`, [id]);
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents, vf_hash) values ($1, 'issued', '2026-01-01', 1, 1, 'x')`, [A]);
  });
});

describe("review_invoices", () => {
  it("revisa gastos en bloque: confirma, rechaza y fija el porcentaje del uso mixto, con IVA aparte", async () => {
    const a = await insertInvoice(A, { direction: "received", number: "R-1", ...pending });
    const b = await insertInvoice(A, { direction: "received", number: "R-2", ...pending });
    const c = await insertInvoice(A, { direction: "received", number: "R-3", ...pending });
    const v = await insertInvoice(A, { direction: "received", number: "R-4", ...pending });
    const n = await as<{ review_invoices: number }>(
      A,
      "aal1",
      `select public.review_invoices($1::jsonb)`,
      [JSON.stringify([{ id: a, deductibility: "deductible" }, { id: b, deductibility: "not_deductible" }, { id: c, deductibility: "partial", deductible_share: 6 }, { id: v, deductibility: "not_deductible", deductible_share_iva: 50 }])],
    );
    expect(n[0].review_invoices).toBe(4);
    const rows = (await db.query<{ number: string; deductibility: string; deductible_share: string | null; deductible_share_iva: string | null }>(`select number, deductibility, deductible_share::text, deductible_share_iva::text from public.invoices where id in ($1,$2,$3,$4) order by number`, [a, b, c, v])).rows;
    expect(rows).toEqual([
      { number: "R-1", deductibility: "deductible", deductible_share: null, deductible_share_iva: null },
      { number: "R-2", deductibility: "not_deductible", deductible_share: null, deductible_share_iva: null },
      { number: "R-3", deductibility: "partial", deductible_share: "6.00", deductible_share_iva: null },
      { number: "R-4", deductibility: "not_deductible", deductible_share: null, deductible_share_iva: "50.00" },
    ]);
    const log = (await db.query<{ field: string; source: string }>(`select field, source from public.invoice_corrections where invoice_id = $1`, [a])).rows;
    expect(log).toEqual([{ field: "deductibility", source: "user" }]);
  });

  it("solo toca gastos POR REVISAR: uno ya revisado no se vuelve a cambiar", async () => {
    const id = await insertInvoice(A, { direction: "received", number: "R-5", extra: "deductibility", extraVal: "'deductible'" });
    const n = await as<{ review_invoices: number }>(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id, deductibility: "not_deductible" }])]);
    expect(n[0].review_invoices).toBe(0);
    expect((await one<{ deductibility: string }>(`select deductibility from public.invoices where id = $1`, [id])).deductibility).toBe("deductible");
  });

  it("con segundo factor verificado exige aal2", async () => {
    const id = await insertInvoice(M, { direction: "received", number: "RM-1", ...pending });
    const items = JSON.stringify([{ id, deductibility: "deductible" }]);
    await failsWith(M, "aal1", `select public.review_invoices($1::jsonb)`, [items], "mfa_required");
    const n = await as<{ review_invoices: number }>(M, "aal2", `select public.review_invoices($1::jsonb)`, [items]);
    expect(n[0].review_invoices).toBe(1);
  });

  it("ignora gastos de otro titular y facturas emitidas; rechaza datos inválidos y más de 200", async () => {
    const theirs = await insertInvoice(B, { direction: "received", number: "R-9", ...pending });
    const issued = await insertInvoice(A, { direction: "issued", number: "R-10" });
    const n = await as<{ review_invoices: number }>(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: theirs, deductibility: "deductible" }, { id: issued, deductibility: "deductible" }])]);
    expect(n[0].review_invoices).toBe(0);
    expect((await one<{ deductibility: string }>(`select deductibility from public.invoices where id = $1`, [theirs])).deductibility).toBe("pending_review");
    await fails(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: theirs, deductibility: "partial" }])]);
    for (const s of [100, 0, 99.999]) await fails(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: theirs, deductibility: "partial", deductible_share: s }])]);
    await fails(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: theirs, deductibility: "pending_review" }])]);
    await fails(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify([{ id: theirs, deductibility: "deductible", deductible_share_iva: 101 }])]);
    await fails(A, "aal1", `select public.review_invoices($1::jsonb)`, [JSON.stringify(Array.from({ length: 201 }, () => ({ id: theirs, deductibility: "deductible" })))]);
  });
});

describe("columnas nuevas", () => {
  it("una factura recibida con retención exige indicar el modelo; las emitidas no pueden llevar clase de retención", async () => {
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, withholding_rate, withholding_cents, total_cents, status) values ($1, 'received', '2026-02-01', 100000, 15, 15000, 85000, 'confirmed')`, [A]);
    await as(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, payment_date, base_cents, withholding_rate, withholding_cents, withholding_kind, total_cents, status) values ($1, 'received', '2026-02-01', '2026-04-03', 100000, 15, 15000, 'profesional', 85000, 'confirmed')`, [A]);
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, withholding_kind, total_cents, status) values ($1, 'issued', '2026-02-01', 100, 'alquiler', 100, 'confirmed')`, [A]);
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, withholding_kind, total_cents) values ($1, 'received', '2026-02-01', 100, 'otro', 100)`, [A]);
  });

  it("el vencimiento no puede ser anterior a la emisión", async () => {
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, due_date, base_cents, total_cents, status) values ($1, 'issued', '2026-02-10', '2026-02-01', 100, 100, 'confirmed')`, [A]);
  });

  it("uso mixto: porcentaje obligatorio y estrictamente entre 0 y 100; IVA aparte solo en gastos", async () => {
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents, deductibility) values ($1, 'received', '2026-02-10', 100, 100, 'partial')`, [A]);
    for (const s of [0, 100, 99.999]) await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents, deductibility, deductible_share) values ($1, 'received', '2026-02-10', 100, 100, 'partial', $2)`, [A, s]);
    await as(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents, deductibility, deductible_share, deductible_share_iva) values ($1, 'received', '2026-02-10', 100, 100, 'partial', 6, 100)`, [A]);
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents, deductible_share_iva) values ($1, 'issued', '2026-02-10', 100, 100, 50)`, [A]);
  });

  it("home_office_percent: solo 0-100 y solo el propio perfil", async () => {
    await as(A, "aal1", `update public.profiles set home_office_percent = 12.5 where id = $1`, [A]);
    await fails(A, "aal1", `update public.profiles set home_office_percent = 101 where id = $1`, [A]);
    await as(B, "aal1", `update public.profiles set home_office_percent = 99 where id = $1`, [A]); // 0 filas por RLS
    expect((await one<{ p: string }>(`select home_office_percent::text as p from public.profiles where id = $1`, [A])).p).toBe("12.50");
  });
});
