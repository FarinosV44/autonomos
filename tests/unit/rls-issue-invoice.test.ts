/**
 * Migración 20261203000300 (issue_invoice) sobre las migraciones reales en PGlite: una sola transacción comprueba titular, segundo
 * factor, perfil, cadena verificada, trimestre no presentado, régimen e importes; reserva el número y crea la factura. Si algo
 * falla, no se gasta número (sin huecos). Un doble envío con el mismo token devuelve la misma factura. Después, el servidor
 * registra la factura de verdad (registerIssuedInvoice contra verifactu_append_record), con FechaOperacion en el XML.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { localIsoDate, type SistemaInformatico } from "@/lib/verifactu";
import { registerIssuedInvoice, type AppendArgs, type AppendResult, type ChainHead, type InvoiceForVerifactu, type StoredRecord, type VerifactuStore } from "@/server/verifactu/register";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-0000-4000-8000-0000000000a1"; // cadena verificada
const U = "aaaaaaaa-0000-4000-8000-0000000000a2"; // sin cadena verificada
const M = "aaaaaaaa-0000-4000-8000-0000000000a3"; // con segundo factor
const K = "aaaaaaaa-0000-4000-8000-0000000000a4"; // criterio de caja
const NIF_A = "89890001K";
let db: PGlite;
const TODAY = localIsoDate(new Date());
const SIF: SistemaInformatico = {
  NombreRazon: "Productor de Pruebas SL", NIF: "00000000T", NombreSistemaInformatico: "Asesoria Fiscal Digital", IdSistemaInformatico: "AF", Version: "1.0.0", NumeroInstalacion: "test-0001",
  TipoUsoPosibleSoloVerifactu: "S", TipoUsoPosibleMultiOT: "S", IndicadorMultiplesOT: "S",
};

async function as<T>(userId: string, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, aal, role: "authenticated" })]);
    await tx.query(`set local role authenticated`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const asService = <T,>(sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "service_role" })]);
    await tx.query(`set local role service_role`);
    return (await tx.query<T>(sql, params)).rows;
  });

const ISSUE = `select invoice_id, invoice_number, created from public.issue_invoice($1, $2, $3::date, $4::date, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20::date)`;
let tok = 0;
const token = () => `00000000-0000-4000-8000-${String(++tok).padStart(12, "0")}`;
type Args = { request?: string; series?: string; date?: string; op?: string | null; quantity?: number; unit?: number; base?: number; vat?: number; vatCents?: number; zero?: string | null; wh?: number; address?: string; client?: string };
function args(o: Args = {}) {
  const quantity = o.quantity ?? 2;
  const unit = o.unit ?? 50_000;
  const base = o.base ?? Math.round(quantity * unit);
  const vat = o.vat ?? 21;
  const vatCents = o.vatCents ?? Math.round((base * vat) / 100);
  const wh = o.wh ?? 15;
  const whCents = Math.round((base * wh) / 100);
  return [o.request ?? token(), o.series ?? "A", o.date ?? TODAY, o.op ?? null, o.address ?? "Calle Mayor 1, 46001 Valencia", "Cliente de Prueba SL", "B12345674", o.client ?? "Avenida del Puerto 2, 46021 Valencia", "Diseño web", quantity, unit, base, vat, vatCents, o.zero ?? null, wh, whCents, base + vatCents - whCents, "pending", null];
}
const issue = (user: string, o: Args = {}, aal: "aal1" | "aal2" = "aal1") => as<{ invoice_id: string; invoice_number: string; created: boolean }>(user, aal, ISSUE, args(o));
const lastNumber = async (owner: string, series = "A") =>
  (await db.query<{ n: number }>(`select last_number::int as n from public.invoice_number_sequences where owner_id = $1 and series = $2`, [owner, series])).rows[0]?.n ?? 0;

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, U, M, K]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`update public.profiles set tax_id = $2, full_name = 'Emisor A' where id = $1`, [A, NIF_A]);
  await db.query(`update public.profiles set tax_id = '12345678Z', full_name = 'Emisor U' where id = $1`, [U]);
  await db.query(`update public.profiles set tax_id = '00000001R', full_name = 'Emisor M' where id = $1`, [M]);
  await db.query(`update public.profiles set tax_id = '00000002W', full_name = 'Emisor K', vat_regime = 'criterio_caja' where id = $1`, [K]);
  for (const [o, n] of [[A, NIF_A], [M, "00000001R"], [K, "00000002W"]]) {
    await db.query(`insert into public.verifactu_chains (issuer_nif, owner_id, verified_at) values ($1, $2, now())`, [n, o]);
    // issue_invoice también exige un certificado vigente del mismo NIF (20261203000200).
    await db.query(
      `insert into public.verifactu_certificates (owner_id, nif, kind, holder_name, issuer_name, fingerprint_sha256, not_before, not_after, key_enc, cert_enc)
       values ($1, $2, 'persona_fisica', 'TITULAR DE PRUEBA', 'AC DE PRUEBAS', $3, now() - interval '1 day', now() + interval '1 year', 'v1.QQ==', 'v1.QQ==')`,
      [o, n, "C".repeat(64)],
    );
  }
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [M]);
}, 60_000);

describe("issue_invoice", () => {
  it("crea la emitida confirmada con número correlativo, domicilios, cantidad, precio y token; guarda el domicilio en el perfil", async () => {
    const [r] = await issue(A, { op: "2026-01-15" > TODAY ? null : "2026-01-15" });
    expect(r.created).toBe(true);
    expect(r.invoice_number).toBe(`${TODAY.slice(0, 4)}-0001`);
    const [i] = await asService<Record<string, unknown>>(
      `select status, direction, series, number, issuer_address, counterparty_address, quantity::float8 as quantity, unit_price_cents::int as unit_price_cents, base_cents::int as base_cents, total_cents::int as total_cents, deductibility from public.invoices where id = $1`,
      [r.invoice_id],
    );
    expect(i).toMatchObject({ status: "confirmed", direction: "issued", series: "A", number: r.invoice_number, issuer_address: "Calle Mayor 1, 46001 Valencia", counterparty_address: "Avenida del Puerto 2, 46021 Valencia", quantity: 2, unit_price_cents: 50_000, base_cents: 100_000, total_cents: 106_000, deductibility: "not_applicable" });
    const [p] = await asService<{ fiscal_address: string }>(`select fiscal_address from public.profiles where id = $1`, [A]);
    expect(p.fiscal_address).toBe("Calle Mayor 1, 46001 Valencia");
  });

  it("doble envío con el mismo token: la misma factura y ningún número más", async () => {
    const t = token();
    const [a] = await issue(A, { request: t });
    const before = await lastNumber(A);
    const [b] = await issue(A, { request: t });
    expect(b).toEqual({ ...a, created: false });
    expect(await lastNumber(A)).toBe(before);
  });

  it("sin cadena verificada, con trimestre presentado, con criterio de caja o con importes que no cuadran: error y sin gastar número", async () => {
    await expect(issue(U)).rejects.toThrow(/issuer_unverified/);
    expect(await lastNumber(U)).toBe(0);
    await expect(issue(K)).rejects.toThrow(/cash_basis_unsupported/);
    // Cadena verificada pero certificado caducado: tampoco (ni se gasta número).
    await db.query(`update public.verifactu_certificates set not_after = now() - interval '1 second' where owner_id = $1`, [A]);
    const beforeA = await lastNumber(A);
    await expect(issue(A)).rejects.toThrow(/issuer_unverified/);
    expect(await lastNumber(A)).toBe(beforeA);
    await db.query(`update public.verifactu_certificates set not_after = now() + interval '1 year' where owner_id = $1`, [A]);

    const before = await lastNumber(A);
    await expect(issue(A, { base: 100_001 })).rejects.toThrow(/amounts_mismatch/);
    await expect(issue(A, { vatCents: 1 })).rejects.toThrow(/amounts_mismatch/);
    await expect(issue(A, { vat: 0, vatCents: 0 })).rejects.toThrow(/zero_rate_treatment_required/);
    await expect(issue(A, { series: "A-B" })).rejects.toThrow(/invalid_series/);
    await expect(issue(A, { address: " " })).rejects.toThrow(/issuer_address_missing/);
    await expect(issue(A, { client: "" })).rejects.toThrow(/invalid_invoice/);
    await expect(issue(A, { date: "2024-10-27" })).rejects.toThrow(/invalid_issue_date/);
    expect(await lastNumber(A)).toBe(before);

    // Trimestre presentado (303) de una fecha pasada del mismo año o del anterior.
    const past = new Date(Date.now() - 200 * 86_400_000);
    const pastIso = localIsoDate(past);
    const q = Math.ceil(Number(pastIso.slice(5, 7)) / 3);
    await db.query(`insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at, receipt_csv) values ($1, '303', $2, $3, 'filed', '{}', 'v1', now(), now(), 'CSVPRUEBA0000009')`, [A, Number(pastIso.slice(0, 4)), `${q}T`]);
    if (pastIso >= "2024-10-28") await expect(issue(A, { date: pastIso, series: "P" })).rejects.toThrow(/period_filed/);
    expect(await lastNumber(A, "P")).toBe(0);
  });

  it("exige segundo factor si el titular lo tiene", async () => {
    await expect(issue(M, {}, "aal1")).rejects.toThrow(/mfa_required/);
    const [r] = await issue(M, {}, "aal2");
    expect(r.created).toBe(true);
  });

  it("salta los números que ya usa otra emitida (p. ej. registrada a mano): sin repetir y sin huecos", async () => {
    const year = TODAY.slice(0, 4);
    await db.query(
      `insert into public.invoices (owner_id, direction, series, number, issue_date, counterparty_name, counterparty_tax_id, concept, base_cents, vat_rate, vat_cents, withholding_rate, withholding_cents, total_cents, status)
       values ($1, 'issued', 'S', $2, $3, 'Otro', 'B12345674', 'x', 100, 21, 21, 0, 0, 121, 'confirmed')`,
      [A, `${year}-0001`, TODAY],
    );
    const [r] = await issue(A, { series: "S" });
    expect(r.invoice_number).toBe(`${year}-0002`);
  });

  it("IVA 0 % exenta: guarda la causa y el registro sale con OperacionExenta E1 y FechaOperacion", async () => {
    const op = localIsoDate(new Date(Date.now() - 2 * 86_400_000));
    const [r] = await issue(A, { vat: 0, vatCents: 0, zero: "E1", series: "Z", op });
    const res = await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: r.invoice_id }, { now: () => new Date(), sif: SIF, environment: "preproduction" });
    expect(res).toMatchObject({ ok: true });
    const [rec] = await asService<{ xml: string }>(`select xml from public.verifactu_records where invoice_id = $1`, [r.invoice_id]);
    expect(rec.xml).toContain("<sf:OperacionExenta>E1</sf:OperacionExenta>");
    const aeat = `${op.slice(8, 10)}-${op.slice(5, 7)}-${op.slice(0, 4)}`;
    expect(rec.xml).toContain(`<sf:TipoFactura>F1</sf:TipoFactura><sf:FechaOperacion>${aeat}</sf:FechaOperacion><sf:DescripcionOperacion>`);
  });

  it("el cliente no puede llamar a reserve_invoice_number ni escribir las columnas nuevas directamente", async () => {
    await expect(as(A, "aal1", `select public.reserve_invoice_number($1, 'A', 2026)`, [A])).rejects.toThrow();
    await expect(as(A, "aal1", `update public.profiles set fiscal_address = 'x' where id = $1`, [A])).rejects.toThrow();
  });
});

function pgStore(): VerifactuStore {
  return {
    async loadInvoice(id) {
      const [r] = await asService<InvoiceForVerifactu>(
        `select id, owner_id, direction, status, series, number, issue_date::text as issue_date, operation_date::text as operation_date, vat_zero_reason, counterparty_name, counterparty_tax_id, concept, base_cents::int as base_cents, vat_rate::float8 as vat_rate, vat_cents::int as vat_cents, is_rectifying, vf_hash from public.invoices where id = $1`,
        [id],
      );
      return r ?? null;
    },
    async loadIssuer(owner) {
      const [r] = await asService<{ tax_id: string | null; full_name: string | null }>(`select tax_id, full_name from public.profiles where id = $1`, [owner]);
      return r ?? null;
    },
    async chainHead(nif) {
      const [r] = await asService<ChainHead>(`select issuer_nif, owner_id, last_seq::int as last_seq, last_hash, last_num_serie, last_fecha_expedicion::text as last_fecha_expedicion from public.verifactu_chains where issuer_nif = $1`, [nif]);
      return r ?? null;
    },
    async findRecord(invoiceId, kind) {
      const [r] = await asService<StoredRecord>(`select id, hash, chain_seq::int as chain_seq, issuer_nif, num_serie, fecha_expedicion::text as fecha_expedicion from public.verifactu_records where invoice_id = $1 and kind = $2`, [invoiceId, kind]);
      return r ?? null;
    },
    async append(a: AppendArgs): Promise<AppendResult> {
      const [r] = await asService<{ record_id: string; chain_seq: number }>(
        `select record_id, chain_seq::int as chain_seq from public.verifactu_append_record($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11, $12, $13, $14, $15, $16)`,
        [a.p_owner, a.p_invoice_id, a.p_kind, a.p_issuer_nif, a.p_expected_seq, a.p_prev_hash, a.p_hash, a.p_hash_input, a.p_num_serie, a.p_fecha_expedicion, a.p_tipo_factura, a.p_cuota_total_cents, a.p_importe_total_cents, a.p_generated_at_text, a.p_xml, a.p_core_version],
      );
      return { ok: true, recordId: r.record_id, chainSeq: r.chain_seq };
    },
  };
}
