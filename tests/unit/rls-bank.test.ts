/**
 * Migración 20261202000500: extractos y movimientos bancarios, deduplicación, y confirmación y deshacer del emparejamiento
 * a través de edit_invoice (con sus bloqueos), sobre las migraciones reales en PGlite.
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
const F = "ffffffff-0000-0000-0000-0000000000f1"; // con el 1T presentado
const G = "99999999-0000-0000-0000-0000000000a9"; // se borra su cuenta con un movimiento ya casado
let db: PGlite;

async function as<T>(userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const hash = (n: number) => n.toString(16).padStart(64, "0");

interface Mv { booking_date?: string; value_date: string; amount_cents: number; concept?: string; reference?: string; hash: string }
const mvOf = (n: number, value: string, cents: number, concept = "CONCEPTO"): Mv => ({ booking_date: value, value_date: value, amount_cents: cents, concept, reference: "", hash: hash(n) });

async function importAs(u: string, movements: Mv[], opts: { aal?: "aal1" | "aal2"; source?: string; label?: string | null } = {}) {
  const r = await as<{ import_bank_statement: { statement_id: string | null; inserted: number; duplicates: number } }>(
    u,
    opts.aal ?? "aal1",
    `select public.import_bank_statement($1, 'extracto.n43', $2, '2026-11-01', '2026-11-30', $3::jsonb)`,
    [opts.source ?? "norma43", opts.label === undefined ? "···· 6789" : opts.label, JSON.stringify(movements)],
  );
  return r[0].import_bank_statement;
}
type Result = { movement_id: string; ok: boolean; error?: string };
const confirm = async (u: string, items: Array<{ movement_id: string; invoice_id: string; score?: number }>, aal: "aal1" | "aal2" = "aal1") =>
  (await as<{ confirm_bank_matches: Result[] }>(u, aal, `select public.confirm_bank_matches($1::jsonb)`, [JSON.stringify(items)]))[0].confirm_bank_matches;
const undo = async (u: string, id: string, aal: "aal1" | "aal2" = "aal1") => (await as<{ undo_bank_match: { restored: boolean } }>(u, aal, `select public.undo_bank_match($1)`, [id]))[0].undo_bank_match;
const movementId = async (u: string, h: number) => (await one<{ id: string }>(`select id from public.bank_movements where owner_id = $1 and movement_hash = $2`, [u, hash(h)])).id;
const movement = (id: string) => one<{ status: string; matched_invoice_id: string | null; prev_payment_status: string | null; matched_score: number | null }>(`select status, matched_invoice_id, prev_payment_status, matched_score from public.bank_movements where id = $1`, [id]);
const invoice = (id: string) => one<{ payment_status: string; payment_date: string | null }>(`select payment_status, payment_date::text from public.invoices where id = $1`, [id]);

async function insertInvoice(owner: string, o: { direction?: "issued" | "received"; number: string; date?: string; withholding?: boolean; status?: string; payment?: string }) {
  const received = o.direction === "received";
  const wh = o.withholding && received;
  const total = wh ? 10_000 + 2_100 - 1_500 : 12_100;
  const r = await db.query<{ id: string }>(
    `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_rate, vat_cents, total_cents, status, deductibility, payment_status${wh ? ", withholding_rate, withholding_cents, withholding_kind" : ""})
     values ($1, $2, $3, $4, 10000, 21, 2100, ${total}, $5, $6, $7${wh ? ", 15, 1500, 'profesional'" : ""}) returning id`,
    [owner, o.direction ?? "issued", o.number, o.date ?? "2026-10-20", o.status ?? "confirmed", received ? "deductible" : "not_applicable", o.payment ?? "pending"],
  );
  return r.rows[0].id;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, M, F, G]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [M]);
  await db.query(`insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at, receipt_csv) values ($1, '303', 2026, '1T', 'filed', '{}', 'v', now(), now(), 'CSV')`, [F]);
}, 60_000);

describe("importar un extracto", () => {
  it("guarda el extracto y sus movimientos de una vez, y cada titular solo ve los suyos", async () => {
    const r = await importAs(A, [mvOf(1, "2026-11-03", 12_100), mvOf(2, "2026-11-07", -1_595), mvOf(3, "2026-11-12", -36_300)]);
    expect(r).toMatchObject({ inserted: 3, duplicates: 0 });
    expect(r.statement_id).toMatch(/^[0-9a-f-]{36}$/);
    const st = await as<{ movements_count: number; account_label: string; source: string }>(A, "aal1", `select movements_count, account_label, source from public.bank_statements`);
    expect(st).toEqual([{ movements_count: 3, account_label: "···· 6789", source: "norma43" }]);
    await importAs(B, [mvOf(1, "2026-11-03", 5_000)], { source: "csv" }); // la misma huella en OTRO titular no choca
    expect((await as(B, "aal1", `select id from public.bank_movements`)).length).toBe(1);
    expect((await as(A, "aal1", `select id from public.bank_movements`)).length).toBe(3);
  });

  it("deduplica por huella al subir un extracto que se solapa y no deja extractos vacíos", async () => {
    const r = await importAs(A, [mvOf(3, "2026-11-12", -36_300), mvOf(4, "2026-11-20", 60_500)]);
    expect(r).toMatchObject({ inserted: 1, duplicates: 1 });
    expect((await as<{ movements_count: number }>(A, "aal1", `select movements_count from public.bank_statements order by created_at desc, id limit 1`))[0].movements_count).toBeGreaterThan(0);
    const again = await importAs(A, [mvOf(3, "2026-11-12", -36_300), mvOf(4, "2026-11-20", 60_500)]);
    expect(again).toEqual({ statement_id: null, inserted: 0, duplicates: 2 });
    expect(Number((await one<{ n: string }>(`select count(*) n from public.bank_statements where owner_id = $1`, [A])).n)).toBe(2);
    expect(Number((await one<{ n: string }>(`select count(*) n from public.bank_movements where owner_id = $1`, [A])).n)).toBe(4);
  });

  it("valida la entrada: origen, tamaño, importes, huella y tipos", async () => {
    await expect(importAs(A, [mvOf(10, "2026-11-03", 100)], { source: "excel" })).rejects.toThrow("invalid_source");
    await expect(importAs(A, [])).rejects.toThrow("invalid_movements");
    await expect(importAs(A, Array.from({ length: 3001 }, (_, i) => mvOf(100_000 + i, "2026-11-03", 1)))).rejects.toThrow("invalid_movements");
    await expect(importAs(A, [mvOf(11, "2026-11-03", 0)])).rejects.toThrow();
    await expect(importAs(A, [mvOf(12, "2026-11-03", 10_000_000_001)])).rejects.toThrow();
    await expect(importAs(A, [{ ...mvOf(13, "2026-11-03", 100), hash: "nope" }])).rejects.toThrow();
    await expect(importAs(A, [{ ...mvOf(14, "1999-01-01", 100) }])).rejects.toThrow();
    await expect(as(A, "aal1", `select public.import_bank_statement('csv', null, null, null, null, '{"a":1}'::jsonb)`)).rejects.toThrow("invalid_movements");
    // Una llamada fallida no deja medio extracto.
    expect(Number((await one<{ n: string }>(`select count(*) n from public.bank_statements where owner_id = $1`, [A])).n)).toBe(2);
    // El texto largo se recorta en lugar de fallar.
    const r = await importAs(A, [mvOf(15, "2026-11-03", 100, "x".repeat(900))], { label: null });
    expect(r.inserted).toBe(1);
    expect((await one<{ n: number }>(`select char_length(concept) n from public.bank_movements where movement_hash = $1 and owner_id = $2`, [hash(15), A])).n).toBe(600);
  });

  it("topes por titular: demasiados extractos o movimientos", async () => {
    await db.query(`insert into public.bank_statements (owner_id, source, movements_count) select $1, 'csv', 0 from generate_series(1, 500)`, [F]);
    await expect(importAs(F, [mvOf(1, "2026-11-03", 100)])).rejects.toThrow("too_many_statements");
    await db.query(`delete from public.bank_statements where owner_id = $1`, [F]);
  });

  it("el cliente no inserta ni modifica directamente; no hay UPDATE ni DELETE de movimientos", async () => {
    const stmt = (await one<{ id: string }>(`select id from public.bank_statements where owner_id = $1 limit 1`, [A])).id;
    await expect(as(A, "aal1", `insert into public.bank_statements (owner_id, source, movements_count) values ($1, 'csv', 1)`, [A])).rejects.toThrow();
    await expect(as(A, "aal1", `insert into public.bank_movements (owner_id, statement_id, booking_date, value_date, amount_cents, movement_hash) values ($1, $2, '2026-11-01', '2026-11-01', 1, $3)`, [A, stmt, hash(999)])).rejects.toThrow();
    await expect(as(A, "aal1", `update public.bank_movements set status = 'matched' where owner_id = $1`, [A])).rejects.toThrow();
    await expect(as(A, "aal1", `delete from public.bank_movements where owner_id = $1`, [A])).rejects.toThrow();
    await expect(as(A, "aal1", `update public.bank_statements set movements_count = 1 where owner_id = $1`, [A])).rejects.toThrow();
  });

  it("anónimo no lee ni importa; con segundo factor verificado exige aal2", async () => {
    await expect(as(null, "aal1", `select * from public.bank_movements`)).rejects.toThrow();
    await expect(as(null, "aal1", `select public.import_bank_statement('csv', null, null, null, null, '[]'::jsonb)`)).rejects.toThrow();
    await expect(importAs(M, [mvOf(1, "2026-11-03", 100)], { aal: "aal1" })).rejects.toThrow("mfa_required");
    await importAs(M, [mvOf(1, "2026-11-03", 100)], { aal: "aal2" });
    expect(await as(M, "aal1", `select * from public.bank_movements`)).toEqual([]);
    expect(await as(M, "aal1", `select * from public.bank_statements`)).toEqual([]);
    expect((await as(M, "aal2", `select * from public.bank_movements`)).length).toBe(1);
    await expect(confirm(M, [{ movement_id: await movementId(M, 1), invoice_id: A }], "aal1")).rejects.toThrow("mfa_required");
    await expect(undo(M, await movementId(M, 1), "aal1")).rejects.toThrow("mfa_required");
  });
});

describe("confirmar emparejamientos", () => {
  it("cobro: marca la emitida como cobrada con la fecha valor del movimiento y deja la corrección registrada", async () => {
    const inv = await insertInvoice(A, { number: "F-1" });
    const mid = await movementId(A, 1); // +121,00 el 03/11
    expect(await confirm(A, [{ movement_id: mid, invoice_id: inv, score: 97 }])).toEqual([{ movement_id: mid, ok: true }]);
    expect(await invoice(inv)).toEqual({ payment_status: "paid", payment_date: "2026-11-03" });
    expect(await movement(mid)).toEqual({ status: "matched", matched_invoice_id: inv, prev_payment_status: "pending", matched_score: 97 });
    const log = await db.query<{ field: string; source: string }>(`select field, source from public.invoice_corrections where invoice_id = $1 order by field`, [inv]);
    expect(log.rows.map((r) => r.field)).toEqual(expect.arrayContaining(["payment_date", "payment_status"]));
    expect(new Set(log.rows.map((r) => r.source))).toEqual(new Set(["user"]));
  });

  it("pago: la recibida (importe negativo) se marca pagada; el importe es el total neto de retención", async () => {
    const plain = await insertInvoice(A, { direction: "received", number: "G-1" });
    const withh = await insertInvoice(A, { direction: "received", number: "G-2", withholding: true }); // total 10.000 + 2.100 − 1.500 = 10.600
    await importAs(A, [mvOf(20, "2026-11-12", -12_100), mvOf(21, "2026-11-13", -10_600)]);
    const r = await confirm(A, [
      { movement_id: await movementId(A, 20), invoice_id: plain },
      { movement_id: await movementId(A, 21), invoice_id: withh },
    ]);
    expect(r.map((x) => x.ok)).toEqual([true, true]);
    expect(await invoice(plain)).toEqual({ payment_status: "paid", payment_date: "2026-11-12" });
    expect(await invoice(withh)).toEqual({ payment_status: "paid", payment_date: "2026-11-13" });
  });

  it("un movimiento no se casa dos veces, ni una factura con dos movimientos", async () => {
    const mid = await movementId(A, 1);
    const other = await insertInvoice(A, { number: "F-2" });
    expect((await confirm(A, [{ movement_id: mid, invoice_id: other }]))[0]).toMatchObject({ ok: false, error: "movement_already_matched" });
    expect((await invoice(other)).payment_status).toBe("pending");
    // Dos movimientos del mismo importe para una sola factura: el primero la salda y el segundo ya no la encuentra pendiente.
    await importAs(A, [mvOf(30, "2026-11-20", 12_100), mvOf(31, "2026-11-21", 12_100)]);
    const r = await confirm(A, [
      { movement_id: await movementId(A, 30), invoice_id: other },
      { movement_id: await movementId(A, 31), invoice_id: other },
    ]);
    expect(r.map((x) => [x.ok, x.error])).toEqual([[true, undefined], [false, "invoice_not_pending"]]);
    expect((await movement(await movementId(A, 31))).status).toBe("pending");
    expect(await invoice(other)).toEqual({ payment_status: "paid", payment_date: "2026-11-20" });
  });

  it("invoice_already_matched: si la factura vuelve a pendiente a mano mientras sigue vinculada, el índice único impide casarla con otro movimiento", async () => {
    const inv = await insertInvoice(A, { number: "F-2B" });
    await importAs(A, [mvOf(140, "2026-11-22", 12_100), mvOf(141, "2026-11-23", 12_100)]);
    const first = await movementId(A, 140);
    const second = await movementId(A, 141);
    expect((await confirm(A, [{ movement_id: first, invoice_id: inv }]))[0].ok).toBe(true);
    // La persona revierte el cobro a mano: la factura queda pendiente pero el primer movimiento sigue vinculado a ella.
    await as(A, "aal1", `select public.edit_invoice($1, '{"payment_status":"pending","payment_date":null}')`, [inv]);
    const r = await confirm(A, [{ movement_id: second, invoice_id: inv }]);
    expect(r[0]).toMatchObject({ ok: false, error: "invoice_already_matched" });
    // El elemento fallido no deja nada a medias: ni la factura cobrada ni el segundo movimiento casado.
    expect(await invoice(inv)).toEqual({ payment_status: "pending", payment_date: null });
    expect((await movement(second)).status).toBe("pending");
    expect((await movement(first)).matched_invoice_id).toBe(inv);
    await undo(A, first);
    expect((await confirm(A, [{ movement_id: second, invoice_id: inv }]))[0].ok).toBe(true);
    await undo(A, second);
  });

  it("rechaza importes distintos, sentido contrario, facturas no pendientes o ajenas y movimientos ajenos", async () => {
    const inv = await insertInvoice(A, { number: "F-3" });
    await importAs(A, [mvOf(40, "2026-11-22", 12_099), mvOf(41, "2026-11-22", -12_100), mvOf(42, "2026-11-22", 12_100)]);
    const [m40, m41, m42] = [await movementId(A, 40), await movementId(A, 41), await movementId(A, 42)];
    const r = await confirm(A, [
      { movement_id: m40, invoice_id: inv }, // 1 céntimo de diferencia
      { movement_id: m41, invoice_id: inv }, // cargo contra emitida
    ]);
    expect(r.map((x) => x.error)).toEqual(["amount_mismatch", "amount_mismatch"]);
    const paid = await insertInvoice(A, { number: "F-4", payment: "paid" });
    const unknown = await insertInvoice(A, { number: "F-5", payment: "unknown" });
    const draft = await insertInvoice(A, { number: "F-6", status: "draft" });
    const voided = await insertInvoice(A, { number: "F-7", status: "void" });
    const theirs = await insertInvoice(B, { number: "F-8" });
    const r2 = await confirm(A, [paid, unknown, draft, voided, theirs].map((invoice_id) => ({ movement_id: m42, invoice_id })));
    expect(r2.map((x) => x.error)).toEqual(Array(5).fill("invoice_not_pending").map((e, i) => (i === 4 ? "invoice_not_found" : e)));
    // Movimiento de otro titular o inexistente.
    const bm = await movementId(B, 1);
    expect((await confirm(A, [{ movement_id: bm, invoice_id: inv }]))[0].error).toBe("movement_not_found");
    expect((await confirm(A, [{ movement_id: "00000000-0000-4000-8000-000000000999", invoice_id: inv }]))[0].error).toBe("movement_not_found");
    expect((await confirm(A, [{ movement_id: "no-es-uuid", invoice_id: inv }]))[0]).toMatchObject({ ok: false, error: "error" });
    expect((await invoice(inv)).payment_status).toBe("pending");
    expect((await movement(m42)).status).toBe("pending");
  });

  it("la entrada se valida: lista vacía, no lista o más de 200", async () => {
    await expect(as(A, "aal1", `select public.confirm_bank_matches('[]'::jsonb)`)).rejects.toThrow("invalid_items");
    await expect(as(A, "aal1", `select public.confirm_bank_matches('{}'::jsonb)`)).rejects.toThrow("invalid_items");
    await expect(as(A, "aal1", `select public.confirm_bank_matches($1::jsonb)`, [JSON.stringify(Array.from({ length: 201 }, () => ({})))])).rejects.toThrow("invalid_items");
    await expect(as(null, "aal1", `select public.confirm_bank_matches('[{}]'::jsonb)`)).rejects.toThrow();
  });

  it("respeta los bloqueos de edit_invoice: gasto con retención cuya fecha de pago cae en un trimestre presentado", async () => {
    const withh = await insertInvoice(F, { direction: "received", number: "R-1", date: "2026-02-10", withholding: true });
    await importAs(F, [mvOf(1, "2026-03-20", -10_600), mvOf(2, "2026-05-04", -10_600)]);
    const r1 = await confirm(F, [{ movement_id: await movementId(F, 1), invoice_id: withh }]);
    expect(r1[0]).toMatchObject({ ok: false, error: "period_filed" });
    // Nada cambia: ni la factura ni el movimiento.
    expect(await invoice(withh)).toEqual({ payment_status: "pending", payment_date: null });
    expect((await movement(await movementId(F, 1))).status).toBe("pending");
    // Pagado en el 2T (abierto): se permite.
    expect((await confirm(F, [{ movement_id: await movementId(F, 2), invoice_id: withh }]))[0].ok).toBe(true);
    expect(await invoice(withh)).toEqual({ payment_status: "paid", payment_date: "2026-05-04" });
  });

  it("un gasto SIN retención se paga aunque el trimestre de la factura esté presentado, y un elemento que falla no tumba al resto", async () => {
    const plain = await insertInvoice(F, { direction: "received", number: "R-2", date: "2026-02-11" });
    const withh = await insertInvoice(F, { direction: "received", number: "R-3", date: "2026-02-12", withholding: true });
    await importAs(F, [mvOf(10, "2026-03-25", -12_100), mvOf(11, "2026-03-26", -10_600)]);
    const r = await confirm(F, [
      { movement_id: await movementId(F, 11), invoice_id: withh },
      { movement_id: await movementId(F, 10), invoice_id: plain },
    ]);
    expect(r.map((x) => [x.ok, x.error])).toEqual([[false, "period_filed"], [true, undefined]]);
    expect((await invoice(plain)).payment_status).toBe("paid");
    expect((await invoice(withh)).payment_status).toBe("pending");
  });
});

describe("deshacer", () => {
  it("restaura el estado de cobro anterior y deja el movimiento libre para volver a casarlo", async () => {
    const inv = await insertInvoice(A, { number: "U-1" });
    await importAs(A, [mvOf(50, "2026-11-25", 12_100)]);
    const mid = await movementId(A, 50);
    await confirm(A, [{ movement_id: mid, invoice_id: inv }]);
    expect(await undo(A, mid)).toEqual({ restored: true });
    expect(await invoice(inv)).toEqual({ payment_status: "pending", payment_date: null });
    expect(await movement(mid)).toEqual({ status: "pending", matched_invoice_id: null, prev_payment_status: null, matched_score: null });
    expect((await confirm(A, [{ movement_id: mid, invoice_id: inv }]))[0].ok).toBe(true);
    await undo(A, mid);
  });

  it("no se deshace dos veces ni el movimiento de otro titular", async () => {
    const mid = await movementId(A, 50);
    await expect(undo(A, mid)).rejects.toThrow("movement_not_matched");
    await expect(undo(B, mid)).rejects.toThrow("movement_not_found");
    await expect(as(A, "aal1", `select public.undo_bank_match($1)`, ["00000000-0000-4000-8000-000000000999"])).rejects.toThrow("movement_not_found");
  });

  it("si la persona cambió la factura a mano, solo se separa el movimiento y la factura no se toca", async () => {
    const inv = await insertInvoice(A, { number: "U-2" });
    await importAs(A, [mvOf(60, "2026-11-26", 12_100)]);
    const mid = await movementId(A, 60);
    await confirm(A, [{ movement_id: mid, invoice_id: inv }]);
    await as(A, "aal1", `select public.edit_invoice($1, '{"payment_date":"2026-11-30"}')`, [inv]);
    expect(await undo(A, mid)).toEqual({ restored: false });
    expect(await invoice(inv)).toEqual({ payment_status: "paid", payment_date: "2026-11-30" });
    expect((await movement(mid)).status).toBe("pending");
  });

  it("deshacer respeta los bloqueos: un gasto con retención cuyo trimestre se presentó después no se revierte", async () => {
    const withh = await insertInvoice(A, { direction: "received", number: "U-3", date: "2026-04-10", withholding: true });
    await importAs(A, [mvOf(70, "2026-05-06", -10_600)]);
    const mid = await movementId(A, 70);
    expect((await confirm(A, [{ movement_id: mid, invoice_id: withh }]))[0].ok).toBe(true);
    await db.query(`insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at, receipt_csv) values ($1, '111', 2026, '2T', 'filed', '{}', 'v', now(), now(), 'CSV')`, [A]);
    await expect(undo(A, mid)).rejects.toThrow("period_filed");
    expect((await movement(mid)).status).toBe("matched");
    expect((await invoice(withh)).payment_status).toBe("paid");
    await db.query(`delete from public.tax_filings where owner_id = $1 and model = '111'`, [A]);
  });

  it("deshacer un gasto con retención de un trimestre presentado pagado en uno abierto: solo cuentan los trimestres de la fecha de pago", async () => {
    // Factura del 1T (presentado) pagada el 12/05 (2T abierto): al devolverla a pendiente no cambia ningún modelo presentado.
    const withh = await insertInvoice(F, { direction: "received", number: "R-9", date: "2026-02-14", withholding: true });
    await importAs(F, [mvOf(201, "2026-05-12", -10_600)]);
    const mid = await movementId(F, 201);
    expect((await confirm(F, [{ movement_id: mid, invoice_id: withh }]))[0].ok).toBe(true);
    expect(await undo(F, mid)).toEqual({ restored: true });
    expect(await invoice(withh)).toEqual({ payment_status: "pending", payment_date: null });
    // Con el 2T también presentado, el pago ya entró en el 111/115 de ese trimestre y no se revierte.
    expect((await confirm(F, [{ movement_id: mid, invoice_id: withh }]))[0].ok).toBe(true);
    await db.query(`insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at, receipt_csv) values ($1, '111', 2026, '2T', 'filed', '{}', 'v', now(), now(), 'CSV')`, [F]);
    await expect(undo(F, mid)).rejects.toThrow("period_filed");
    expect((await movement(mid)).status).toBe("matched");
    expect(await invoice(withh)).toEqual({ payment_status: "paid", payment_date: "2026-05-12" });
    await db.query(`delete from public.tax_filings where owner_id = $1 and model = '111'`, [F]);
    expect(await undo(F, mid)).toEqual({ restored: true });
  });

  it("si la factura desaparece, el movimiento sigue casado y se puede deshacer sin restaurar nada", async () => {
    const inv = await insertInvoice(A, { number: "U-4" });
    await importAs(A, [mvOf(80, "2026-11-27", 12_100)]);
    const mid = await movementId(A, 80);
    await confirm(A, [{ movement_id: mid, invoice_id: inv }]);
    await db.query(`delete from public.invoices where id = $1`, [inv]);
    expect(await movement(mid)).toMatchObject({ status: "matched", matched_invoice_id: null });
    expect(await undo(A, mid)).toEqual({ restored: false });
    expect((await movement(mid)).status).toBe("pending");
  });
});

describe("borrar extractos y cuentas", () => {
  it("un extracto con movimientos casados no se borra; sin ellos, sí, con sus movimientos y sin tocar las facturas", async () => {
    const inv = await insertInvoice(A, { number: "D-1" });
    const r = await importAs(A, [mvOf(90, "2026-11-28", 12_100), mvOf(91, "2026-11-28", 7)]);
    const mid = await movementId(A, 90);
    await confirm(A, [{ movement_id: mid, invoice_id: inv }]);
    await as(A, "aal1", `delete from public.bank_statements where id = $1`, [r.statement_id]);
    expect((await as(A, "aal1", `select id from public.bank_statements where id = $1`, [r.statement_id])).length).toBe(1);
    await undo(A, mid);
    await as(B, "aal1", `delete from public.bank_statements where id = $1`, [r.statement_id]); // de otro: 0 filas
    expect((await as(A, "aal1", `select id from public.bank_statements where id = $1`, [r.statement_id])).length).toBe(1);
    await as(A, "aal1", `delete from public.bank_statements where id = $1`, [r.statement_id]);
    expect((await as(A, "aal1", `select id from public.bank_statements where id = $1`, [r.statement_id])).length).toBe(0);
    expect(Number((await one<{ n: string }>(`select count(*) n from public.bank_movements where statement_id = $1`, [r.statement_id])).n)).toBe(0);
    expect(await invoice(inv)).toEqual({ payment_status: "pending", payment_date: null });
  });

  it("al borrar el perfil (borrado de cuenta) se borran extractos y movimientos", async () => {
    expect(Number((await one<{ n: string }>(`select count(*) n from public.bank_movements where owner_id = $1`, [B])).n)).toBeGreaterThan(0);
    await db.query(`delete from public.profiles where id = $1`, [B]);
    expect(Number((await one<{ n: string }>(`select count(*) n from public.bank_movements where owner_id = $1`, [B])).n)).toBe(0);
    expect(Number((await one<{ n: string }>(`select count(*) n from public.bank_statements where owner_id = $1`, [B])).n)).toBe(0);
  });

  it("al borrar el perfil con un movimiento ya casado se borran extractos y movimientos y no queda nada del titular", async () => {
    const inv = await insertInvoice(G, { number: "G-1" });
    await importAs(G, [mvOf(300, "2026-11-10", 12_100), mvOf(301, "2026-11-11", 55)]);
    expect((await confirm(G, [{ movement_id: await movementId(G, 300), invoice_id: inv }]))[0].ok).toBe(true);
    expect((await movement(await movementId(G, 300))).status).toBe("matched");
    await db.query(`delete from public.profiles where id = $1`, [G]);
    for (const t of ["bank_movements", "bank_statements", "invoices"]) {
      expect(Number((await one<{ n: string }>(`select count(*) n from public.${t} where owner_id = $1`, [G])).n)).toBe(0);
    }
  });

  it("las políticas restrictivas mfa_required existen en las dos tablas", async () => {
    const r = await db.query<{ tablename: string }>(`select tablename from pg_policies where schemaname = 'public' and policyname = 'mfa_required' and permissive = 'RESTRICTIVE' and tablename in ('bank_statements', 'bank_movements') order by 1`);
    expect(r.rows.map((x) => x.tablename)).toEqual(["bank_movements", "bank_statements"]);
  });
});
