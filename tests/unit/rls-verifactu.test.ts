/**
 * Migración 20261203000100 sobre las migraciones reales en PGlite: cadena de registros VERI*FACTU por NIF emisor, alta atómica
 * con comparar y cambiar (verifactu_append_record), comprobación independiente de la huella en SQL, inmutabilidad, RLS,
 * reserva de números y unicidad de la numeración. El servidor (registerIssuedInvoice) se ejecuta de verdad contra PGlite con un
 * almacén que usa service_role. NIF de prueba: 89890001K (el de los ejemplos de la AEAT) y NIF sintéticos con control correcto.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildRegistroAlta, buildRegistroAnulacion, hashInputOf, localIsoDate, registroXml, sha256Upper, type SistemaInformatico } from "@/lib/verifactu";
import {
  registerIssuedInvoice,
  voidRegisteredInvoice,
  type AppendArgs,
  type AppendResult,
  type ChainHead,
  type InvoiceForVerifactu,
  type StoredRecord,
  type VerifactuStore,
} from "@/server/verifactu/register";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-0000-0000-0000-0000000000a1";
const B = "bbbbbbbb-0000-0000-0000-0000000000b1";
const C = "cccccccc-0000-0000-0000-0000000000c1"; // mismo NIF que A (no puede usar su cadena)
const NIF_A = "89890001K";
const NIF_B = "12345678Z";
let db: PGlite;

const SIF: SistemaInformatico = {
  NombreRazon: "Productor de Pruebas SL",
  NIF: "00000000T",
  NombreSistemaInformatico: "Asesoria Fiscal Digital",
  IdSistemaInformatico: "AF",
  Version: "1.0.0",
  NumeroInstalacion: "test-0001",
  TipoUsoPosibleSoloVerifactu: "S",
  TipoUsoPosibleMultiOT: "S",
  IndicadorMultiplesOT: "S",
};
const TODAY = localIsoDate(new Date());

async function as<T>(userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const asService = <T,>(sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "service_role" })]);
    await tx.query(`set local role service_role`);
    return (await tx.query<T>(sql, params)).rows;
  });

let seq = 0;
async function issued(owner: string, o: { series?: string | null; number?: string; status?: string; vat?: number; base?: number; nif?: string | null; concept?: string | null } = {}) {
  const base = o.base ?? 100_000;
  const rate = o.vat ?? 21;
  const vat = Math.round((base * rate) / 100);
  const r = await db.query<{ id: string }>(
    `insert into public.invoices (owner_id, direction, series, number, issue_date, counterparty_name, counterparty_tax_id, concept, base_cents, vat_rate, vat_cents, withholding_rate, withholding_cents, total_cents, status)
     values ($1, 'issued', $2, $3, $4, 'Cliente de Prueba SL', $5, $6, $7, $8, $9, 15, $10, $11, $12) returning id`,
    [owner, o.series === undefined ? "A" : o.series, o.number ?? `N-${++seq}`, TODAY, o.nif === undefined ? NIF_B : o.nif, o.concept === undefined ? "Servicios" : o.concept, base, rate, vat, Math.round(base * 0.15), base + vat - Math.round(base * 0.15), o.status ?? "confirmed"],
  );
  return r.rows[0].id;
}

/** Almacén real (service_role sobre PGlite). `beforeAppend` permite colar otra emisión entre la lectura y el guardado. */
function pgStore(hooks: { beforeAppend?: () => Promise<void> } = {}): VerifactuStore {
  return {
    async loadInvoice(id) {
      const [r] = await asService<InvoiceForVerifactu>(
        `select id, owner_id, direction, status, series, number, issue_date::text as issue_date, counterparty_name, counterparty_tax_id, concept, base_cents::int as base_cents, vat_rate::float8 as vat_rate, vat_cents::int as vat_cents, is_rectifying, vf_hash from public.invoices where id = $1`,
        [id],
      );
      return r ?? null;
    },
    async loadIssuer(owner) {
      const [r] = await asService<{ tax_id: string | null; full_name: string | null }>(`select tax_id, full_name from public.profiles where id = $1`, [owner]);
      return r ?? null;
    },
    async chainHead(nif) {
      const [r] = await asService<ChainHead>(
        `select issuer_nif, owner_id, last_seq::int as last_seq, last_hash, last_num_serie, last_fecha_expedicion::text as last_fecha_expedicion from public.verifactu_chains where issuer_nif = $1`,
        [nif],
      );
      return r ?? null;
    },
    async findRecord(invoiceId, kind) {
      const [r] = await asService<StoredRecord>(`select id, hash, chain_seq::int as chain_seq, issuer_nif, num_serie, fecha_expedicion::text as fecha_expedicion from public.verifactu_records where invoice_id = $1 and kind = $2`, [invoiceId, kind]);
      return r ?? null;
    },
    async append(a: AppendArgs): Promise<AppendResult> {
      if (hooks.beforeAppend) {
        const h = hooks.beforeAppend;
        hooks.beforeAppend = undefined;
        await h();
      }
      try {
        const [r] = await asService<{ record_id: string; chain_seq: number }>(
          `select record_id, chain_seq::int as chain_seq from public.verifactu_append_record($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11, $12, $13, $14, $15, $16)`,
          [a.p_owner, a.p_invoice_id, a.p_kind, a.p_issuer_nif, a.p_expected_seq, a.p_prev_hash, a.p_hash, a.p_hash_input, a.p_num_serie, a.p_fecha_expedicion, a.p_tipo_factura, a.p_cuota_total_cents, a.p_importe_total_cents, a.p_generated_at_text, a.p_xml, a.p_core_version],
        );
        return { ok: true, recordId: r.record_id, chainSeq: r.chain_seq };
      } catch (e) {
        const m = String((e as Error).message);
        const k = KNOWN.find((x) => m.includes(x));
        return { ok: false, reason: k === "generated_before_previous" ? "clock_behind" : (k ?? "rejected") };
      }
    },
  };
}
const deps = { now: () => new Date(), sif: SIF, environment: "preproduction" as const };

/**
 * Lo que hace la fase 2 al guardar el certificado: cadena del NIF con titular y verified_at, y el certificado vigente del titular
 * (encadenar lo exige desde 20261203000200). Aquí, como dueño de las tablas; si el titular ya tiene certificado, se conserva.
 */
const verifyIssuer = async (owner: string, nif: string) => {
  await db.query(`insert into public.verifactu_chains (issuer_nif, owner_id, verified_at) values ($1, $2, now())`, [nif, owner]);
  await addCertificate(owner, nif);
};
const addCertificate = (owner: string, nif: string) =>
  db.query(
    `insert into public.verifactu_certificates (owner_id, nif, kind, holder_name, issuer_name, fingerprint_sha256, not_before, not_after, key_enc, cert_enc)
     values ($1, $2, 'persona_fisica', 'TITULAR DE PRUEBA', 'AC DE PRUEBAS', $3, now() - interval '1 day', now() + interval '1 year', 'v1.QQ==', 'v1.QQ==')
     on conflict (owner_id) do nothing`,
    [owner, nif, "C".repeat(64)],
  );
const KNOWN = ["chain_conflict", "issuer_taken", "issuer_unverified", "already_registered", "already_voided", "period_filed", "number_not_unique", "generated_before_previous"] as const;

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, C]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`update public.profiles set tax_id = $2, full_name = 'Emisor A' where id = $1`, [A, NIF_A]);
  await db.query(`update public.profiles set tax_id = $2, full_name = 'Emisor B' where id = $1`, [B, NIF_B]);
  await db.query(`update public.profiles set tax_id = $2, full_name = 'Emisor C' where id = $1`, [C, NIF_A]);
  await verifyIssuer(A, NIF_A);
  await verifyIssuer(B, NIF_B);
}, 60_000);

describe("alta encadenada por el servidor", () => {
  it("primer registro: PrimerRegistro, secuencia 1, huella comprobada por la base de datos y vf_* rellenas", async () => {
    const inv = await issued(A);
    const res = await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps);
    expect(res).toMatchObject({ ok: true, chainSeq: 1, alreadyDone: false });
    const [rec] = await asService<{ prev_hash: string | null; hash: string; hash_input: string; xml: string; remission_status: string; importe_total_cents: number }>(
      `select prev_hash, hash, hash_input, xml, remission_status, importe_total_cents::int as importe_total_cents from public.verifactu_records where invoice_id = $1`,
      [inv],
    );
    expect(rec.prev_hash).toBeNull();
    expect(rec.remission_status).toBe("pending");
    expect(sha256Upper(rec.hash_input)).toBe(rec.hash);
    expect(rec.xml).toContain("<sf:PrimerRegistro>S</sf:PrimerRegistro>");
    // ImporteTotal = base + cuota (la retención del 15 % no resta).
    expect(rec.importe_total_cents).toBe(121_000);
    expect(rec.hash_input).toContain("&CuotaTotal=210.00&ImporteTotal=1210.00&Huella=&");
    const [i] = await asService<{ vf_hash: string; vf_chain_seq: number; vf_prev_hash: string | null }>(`select vf_hash, vf_chain_seq::int as vf_chain_seq, vf_prev_hash from public.invoices where id = $1`, [inv]);
    expect(i).toEqual({ vf_hash: rec.hash, vf_chain_seq: 1, vf_prev_hash: null });
    // Rellenar vf_* no es una corrección de la factura.
    expect(await asService(`select field from public.invoice_corrections where invoice_id = $1`, [inv])).toEqual([]);
  });

  it("el siguiente encadena con el anterior; repetir es idempotente", async () => {
    const inv = await issued(A);
    const res = await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps);
    expect(res).toMatchObject({ ok: true, chainSeq: 2 });
    const again = await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps);
    expect(again).toMatchObject({ ok: true, chainSeq: 2, alreadyDone: true });
    const rows = await asService<{ chain_seq: number; prev_hash: string | null; hash: string }>(`select chain_seq::int as chain_seq, prev_hash, hash from public.verifactu_records where issuer_nif = $1 order by chain_seq`, [NIF_A]);
    expect(rows.map((r) => r.chain_seq)).toEqual([1, 2]);
    expect(rows[1].prev_hash).toBe(rows[0].hash);
  });

  it("dos emisiones a la vez: la que llega tarde recibe chain_conflict, reintenta y encadena con la otra", async () => {
    const first = await issued(A);
    const second = await issued(A);
    // Mientras la primera tiene el registro construido sobre la cabeza N, la segunda se registra entera (N+1).
    const store = pgStore({
      beforeAppend: async () => {
        const r = await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: second }, deps);
        expect(r.ok).toBe(true);
      },
    });
    const r1 = await registerIssuedInvoice(store, { ownerId: A, invoiceId: first }, deps);
    expect(r1.ok).toBe(true);
    const rows = await asService<{ invoice_id: string; chain_seq: number; prev_hash: string | null; hash: string }>(
      `select invoice_id, chain_seq::int as chain_seq, prev_hash, hash from public.verifactu_records where issuer_nif = $1 order by chain_seq`,
      [NIF_A],
    );
    const n = rows.length;
    expect(rows[n - 2].invoice_id).toBe(second);
    expect(rows[n - 1].invoice_id).toBe(first);
    expect(rows[n - 1].prev_hash).toBe(rows[n - 2].hash);
    expect(new Set(rows.map((r) => r.prev_hash)).size).toBe(n); // ninguna huella anterior repetida
  });

  it("la base de datos rechaza un registro construido sobre una cabeza vieja, una huella falsa o datos distintos de la factura", async () => {
    const inv = await issued(A);
    const [head] = await asService<{ last_seq: number; last_hash: string; last_num_serie: string; last_fecha_expedicion: string }>(
      `select last_seq::int as last_seq, last_hash, last_num_serie, to_char(last_fecha_expedicion, 'DD-MM-YYYY') as last_fecha_expedicion from public.verifactu_chains where issuer_nif = $1`,
      [NIF_A],
    );
    const [row] = await asService<{ number: string }>(`select number from public.invoices where id = $1`, [inv]);
    const build = (prev: { seq: number; hash: string } | null, over: Partial<{ importe: number }> = {}) => {
      const r = buildRegistroAlta(
        {
          emisor: { nif: NIF_A, nombreRazon: "Emisor A" },
          numSerieFactura: `A-${row.number}`,
          fechaExpedicion: TODAY,
          tipoFactura: "F1",
          descripcionOperacion: "Servicios",
          destinatarios: [{ nombreRazon: "Cliente de Prueba SL", nif: NIF_B }],
          desglose: [{ tipo: "S1", tipoImpositivo: 21, baseCents: over.importe ?? 100_000, cuotaCents: 21_000 }],
        },
        { previous: prev ? { IDEmisorFactura: NIF_A, NumSerieFactura: head.last_num_serie, FechaExpedicionFactura: head.last_fecha_expedicion, Huella: prev.hash } : null, generatedAt: new Date(), sistemaInformatico: SIF },
      );
      return r;
    };
    const call = (r: ReturnType<typeof build>, expectedSeq: number, o: { hash?: string; importe?: number; input?: string; xml?: string } = {}) =>
      asService(`select * from public.verifactu_append_record($1, $2, 'alta', $3, $4, $5, $6, $7, $8, $9::date, 'F1', 21000, $10, $11, $12, '1.0.0')`, [
        A,
        inv,
        NIF_A,
        expectedSeq,
        expectedSeq === 0 ? null : (r.Encadenamiento as { RegistroAnterior: { Huella: string } }).RegistroAnterior?.Huella,
        o.hash ?? r.Huella,
        o.input ?? hashInputOf(r),
        r.IDFactura.NumSerieFactura,
        TODAY,
        o.importe ?? 121_000,
        r.FechaHoraHusoGenRegistro,
        o.xml ?? registroXml(r),
      ]);
    // Cabeza vieja (la de hace un eslabón): chain_conflict.
    const [older] = await asService<{ hash: string }>(`select hash from public.verifactu_records where issuer_nif = $1 and chain_seq = $2`, [NIF_A, head.last_seq - 1]);
    await expect(call(build({ seq: head.last_seq - 1, hash: older.hash }), head.last_seq - 1)).rejects.toThrow(/chain_conflict/);
    // Pretender ser el primero de una cadena que ya existe.
    await expect(call(build(null), 0)).rejects.toThrow(/chain_conflict/);
    const good = build({ seq: head.last_seq, hash: head.last_hash });
    await expect(call(good, head.last_seq, { hash: "A".repeat(64) })).rejects.toThrow(/hash_mismatch/);
    await expect(call(good, head.last_seq, { input: hashInputOf(good).replace("TipoFactura=F1", "TipoFactura=F2") })).rejects.toThrow(/hash_input_mismatch/);
    await expect(call(good, head.last_seq, { importe: 999 })).rejects.toThrow(/record_mismatch/);
    // El XML dice otro eslabón anterior que la cabeza (o no dice el que es): xml_mismatch.
    const otherPrev = registroXml(good).replace(`<sf:Huella>${head.last_hash}</sf:Huella></sf:RegistroAnterior>`, `<sf:Huella>${"C".repeat(64)}</sf:Huella></sf:RegistroAnterior>`);
    expect(otherPrev).not.toBe(registroXml(good));
    await expect(call(good, head.last_seq, { xml: otherPrev })).rejects.toThrow(/xml_mismatch/);
    const otherSerie = registroXml(good).replace(`<sf:NumSerieFactura>${head.last_num_serie}</sf:NumSerieFactura><sf:FechaExpedicionFactura>`, `<sf:NumSerieFactura>Z-0</sf:NumSerieFactura><sf:FechaExpedicionFactura>`);
    await expect(call(good, head.last_seq, { xml: otherSerie })).rejects.toThrow(/xml_mismatch/);
    // Y el bueno entra.
    expect(await call(good, head.last_seq)).toHaveLength(1);
    await expect(call(good, head.last_seq + 1)).rejects.toThrow(/already_registered/);
  });

  it("valida titular, NIF y estado de la factura", async () => {
    const mine = await issued(A);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: B, invoiceId: mine }, deps)).toEqual({ ok: false, code: "invoice_not_found" });
    const draft = await issued(A, { status: "draft" });
    expect(await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: draft }, deps)).toEqual({ ok: false, code: "not_confirmed" });
    const zero = await issued(A, { vat: 0 });
    expect(await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: zero }, deps)).toEqual({ ok: false, code: "zero_rate_treatment_required" });
    expect(await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: zero, zeroRate: { kind: "exenta", causa: "E1" } }, deps)).toMatchObject({ ok: true });
    // C tiene el mismo NIF que A: no puede escribir en la cadena de A.
    const fromC = await issued(C);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: C, invoiceId: fromC }, deps)).toEqual({ ok: false, code: "issuer_taken" });
    // Sin configuración del sistema no se genera nada.
    expect(await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: mine }, { ...deps, sif: null })).toEqual({ ok: false, code: "sif_not_configured" });
  });

  it("cada NIF tiene su propia cadena", async () => {
    const inv = await issued(B);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: B, invoiceId: inv }, deps)).toMatchObject({ ok: true, chainSeq: 1 });
  });
});

describe("anulación", () => {
  it("encadena, marca la factura como anulada y no se repite", async () => {
    const inv = await issued(A);
    await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps);
    const res = await voidRegisteredInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps);
    expect(res).toMatchObject({ ok: true, alreadyDone: false });
    const [rec] = await asService<{ kind: string; hash_input: string; prev_hash: string }>(`select kind, hash_input, prev_hash from public.verifactu_records where invoice_id = $1 and kind = 'anulacion'`, [inv]);
    expect(rec.hash_input.startsWith(`IDEmisorFacturaAnulada=${NIF_A}&`)).toBe(true);
    const [i] = await asService<{ status: string }>(`select status from public.invoices where id = $1`, [inv]);
    expect(i.status).toBe("void");
    expect(await voidRegisteredInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps)).toMatchObject({ ok: true, alreadyDone: true });
    // La cadena sigue después de la anulación.
    const next = await issued(A);
    const r = await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: next }, deps);
    const [after] = await asService<{ prev_hash: string }>(`select prev_hash from public.verifactu_records where invoice_id = $1`, [next]);
    expect(r.ok).toBe(true);
    const [an] = await asService<{ hash: string }>(`select hash from public.verifactu_records where invoice_id = $1 and kind = 'anulacion'`, [inv]);
    expect(after.prev_hash).toBe(an.hash);
  });

  it("una factura sin alta no se anula por aquí", async () => {
    const inv = await issued(A);
    expect(await voidRegisteredInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps)).toEqual({ ok: false, code: "not_registered" });
  });
});

describe("inmutabilidad y permisos", () => {
  it("nadie borra ni cambia un registro; service_role solo anota la remisión", async () => {
    const [r] = await asService<{ id: string }>(`select id from public.verifactu_records where issuer_nif = $1 order by chain_seq limit 1`, [NIF_A]);
    await expect(asService(`update public.verifactu_records set hash = $2 where id = $1`, [r.id, "B".repeat(64)])).rejects.toThrow();
    await expect(asService(`delete from public.verifactu_records where id = $1`, [r.id])).rejects.toThrow();
    // Ni el dueño de las tablas (rol de las migraciones) puede saltarse el disparador.
    await expect(db.query(`update public.verifactu_records set xml = 'x' where id = $1`, [r.id])).rejects.toThrow(/verifactu_record_immutable/);
    await expect(db.query(`delete from public.verifactu_records where id = $1`, [r.id])).rejects.toThrow(/verifactu_record_immutable/);
    await expect(db.query(`truncate public.verifactu_records cascade`)).rejects.toThrow(/verifactu_(record|chain)_immutable/);
    await expect(db.query(`delete from public.verifactu_chains where issuer_nif = $1`, [NIF_A])).rejects.toThrow();
    expect(await asService(`update public.verifactu_records set remission_status = 'sent', remission_updated_at = now() where id = $1 returning id`, [r.id])).toHaveLength(1);
    // El titular no escribe nada, ni siquiera el estado.
    await expect(as(A, "aal1", `update public.verifactu_records set remission_status = 'accepted' where id = $1`, [r.id])).rejects.toThrow();
    await expect(as(A, "aal1", `insert into public.verifactu_chains (issuer_nif, owner_id) values ('00000001R', $1)`, [A])).rejects.toThrow();
    // Ni llama a las funciones de servicio.
    await expect(as(A, "aal1", `select public.reserve_invoice_number($1, 'A', 2026)`, [A])).rejects.toThrow();
    await expect(as(A, "aal1", `select * from public.verifactu_append_record($1, $1, 'alta', 'x', 0, null, 'x', 'x', 'x', now()::date, 'F1', 0, 0, 'x', 'x', 'x')`, [A])).rejects.toThrow();
    // Las huellas guardadas siguen correspondiendo a su cadena de entrada.
    const all = await asService<{ hash: string; hash_input: string }>(`select hash, hash_input from public.verifactu_records`);
    expect(all.every((x) => sha256Upper(x.hash_input) === x.hash)).toBe(true);
  });

  it("cada titular solo lee lo suyo; anon nada", async () => {
    const mine = await as<{ issuer_nif: string }>(A, "aal1", `select issuer_nif from public.verifactu_records`);
    expect(mine.length).toBeGreaterThan(0);
    expect(new Set(mine.map((r) => r.issuer_nif))).toEqual(new Set([NIF_A]));
    expect((await as<{ issuer_nif: string }>(B, "aal1", `select issuer_nif from public.verifactu_chains`)).map((r) => r.issuer_nif)).toEqual([NIF_B]);
    expect(await as(C, "aal1", `select id from public.verifactu_records`)).toEqual([]);
    await expect(as(null, "aal1", `select id from public.verifactu_records`)).rejects.toThrow();
  });

  it("el XML guardado contiene la huella", async () => {
    const [r] = await asService<{ xml: string; hash: string }>(`select xml, hash from public.verifactu_records where issuer_nif = $1 and chain_seq = 2`, [NIF_A]);
    expect(r.xml).toContain(`<sf:Huella>${r.hash}</sf:Huella></sf:RegistroAlta>`);
  });

  it("borrar la cuenta conserva los registros (sin titular) y la cadena", async () => {
    const D = "dddddddd-0000-0000-0000-0000000000d1";
    await db.query(`insert into auth.users (id, email) values ($1, 'd@example.test')`, [D]);
    await db.query(`update public.profiles set tax_id = '00000001R', full_name = 'Emisor D' where id = $1`, [D]);
    await verifyIssuer(D, "00000001R");
    const inv = await issued(D);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: D, invoiceId: inv }, deps)).toMatchObject({ ok: true });
    await db.query(`delete from public.profiles where id = $1`, [D]);
    const [rec] = await asService<{ owner_id: string | null; invoice_id: string | null }>(`select owner_id, invoice_id from public.verifactu_records where issuer_nif = '00000001R'`);
    expect(rec).toEqual({ owner_id: null, invoice_id: null });
    const [chain] = await asService<{ owner_id: string | null; last_seq: number }>(`select owner_id, last_seq::int as last_seq from public.verifactu_chains where issuer_nif = '00000001R'`);
    expect(chain).toEqual({ owner_id: null, last_seq: 1 });
  });
});

describe("numeración", () => {
  it("reserve_invoice_number da números consecutivos por titular, serie y año", async () => {
    const reserve = (owner: string, series: string, year: number) => asService<{ n: number }>(`select public.reserve_invoice_number($1, $2, $3)::int as n`, [owner, series, year]);
    expect((await reserve(A, "R", 2026))[0].n).toBe(1);
    expect((await reserve(A, "R", 2026))[0].n).toBe(2);
    expect((await reserve(A, " R ", 2026))[0].n).toBe(3);
    expect((await reserve(A, "R", 2027))[0].n).toBe(1);
    expect((await reserve(A, "", 2026))[0].n).toBe(1);
    expect((await reserve(B, "R", 2026))[0].n).toBe(1);
    await expect(reserve(A, "x".repeat(21), 2026)).rejects.toThrow(/invalid_series/);
    await expect(reserve(A, "R", 1999)).rejects.toThrow(/invalid_year/);
    expect((await as<{ last_number: number }>(A, "aal1", `select last_number::int as last_number from public.invoice_number_sequences where series = 'R' and year = 2026`))[0].last_number).toBe(3);
    expect(await as(B, "aal1", `select 1 from public.invoice_number_sequences where owner_id = $1`, [A])).toEqual([]);
  });

  it("facturas no registradas: se mantiene el criterio de duplicado de siempre (importaciones con números repetidos)", async () => {
    await issued(A, { series: "U", number: "1" });
    // Otro cliente, mismo número y año: se admite (el motor lo señala como repetido), como antes de VERI*FACTU.
    await issued(A, { series: "U", number: "1", nif: "00000000T" });
    // Mismo número, fecha y contraparte: el índice de siempre.
    await expect(issued(A, { series: "U", number: "1" })).rejects.toThrow(/invoices_dedupe_idx/);
  });
});

describe("revisión independiente de b095a70", () => {
  it("ALTO 1: con registros encadenados el NIF del perfil no cambia (ni el titular ni el dueño de las tablas)", async () => {
    await expect(as(A, "aal1", `update public.profiles set tax_id = '00000002W' where id = $1`, [A])).rejects.toThrow(/tax_id_locked/);
    await expect(db.query(`update public.profiles set tax_id = '00000002W' where id = $1`, [A])).rejects.toThrow(/tax_id_locked/);
    // Mismo valor, o un perfil sin cadena: se puede.
    await db.query(`update public.profiles set tax_id = $2 where id = $1`, [A, NIF_A]);
    expect(await as(C, "aal1", `update public.profiles set full_name = 'Emisor C2' where id = $1 returning id`, [C])).toHaveLength(1);
  });

  it("ALTO 1: la anulación va a la cadena del NIF del alta aunque el perfil cambiase, y la base de datos exige los datos del alta", async () => {
    const X = "00000003A";
    const inv = await issued(A);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps)).toMatchObject({ ok: true });
    const [alta] = await asService<{ num_serie: string }>(`select num_serie from public.verifactu_records where invoice_id = $1 and kind = 'alta'`, [inv]);
    // Simula un cambio de NIF que se colase (p. ej. anterior al bloqueo) y una cadena verificada del NIF nuevo.
    await db.query(`alter table public.profiles disable trigger profiles_tax_id_lock`);
    await db.query(`update public.profiles set tax_id = $2 where id = $1`, [A, X]);
    await verifyIssuer(A, X);
    try {
      // Llamada directa con el NIF nuevo: rechazada (no es el NIF del alta).
      const an = buildRegistroAnulacion({ emisorNif: X, numSerieFactura: alta.num_serie, fechaExpedicion: TODAY }, { previous: null, generatedAt: new Date(), sistemaInformatico: SIF });
      await expect(
        asService(`select * from public.verifactu_append_record($1, $2, 'anulacion', $3, 0, null, $4, $5, $6, $7::date, null, null, null, $8, $9, '1.0.0')`, [
          A,
          inv,
          X,
          an.Huella,
          hashInputOf(an),
          alta.num_serie,
          TODAY,
          an.FechaHoraHusoGenRegistro,
          registroXml(an),
        ]),
      ).rejects.toThrow(/record_mismatch/);
      // El servidor usa el NIF, la serie-número y la fecha del alta.
      expect(await voidRegisteredInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps)).toMatchObject({ ok: true });
      const [rec] = await asService<{ issuer_nif: string; num_serie: string }>(`select issuer_nif, num_serie from public.verifactu_records where invoice_id = $1 and kind = 'anulacion'`, [inv]);
      expect(rec).toEqual({ issuer_nif: NIF_A, num_serie: alta.num_serie });
      expect(await asService(`select 1 from public.verifactu_records where issuer_nif = $1`, [X])).toEqual([]);
    } finally {
      await db.query(`update public.profiles set tax_id = $2 where id = $1`, [A, NIF_A]);
      await db.query(`alter table public.profiles enable trigger profiles_tax_id_lock`);
    }
  });

  it("ALTO 2: sin cadena verificada (certificado, fase 2) no se registra nada", async () => {
    const E = "eeeeeeee-0000-0000-0000-0000000000e1";
    await db.query(`insert into auth.users (id, email) values ($1, 'e@example.test')`, [E]);
    await db.query(`update public.profiles set tax_id = '00000004G', full_name = 'Emisor E' where id = $1`, [E]);
    const inv = await issued(E);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: E, invoiceId: inv }, deps)).toEqual({ ok: false, code: "issuer_unverified" });
    // Una cadena sin verified_at tampoco vale.
    await db.query(`insert into public.verifactu_chains (issuer_nif, owner_id) values ('00000004G', $1)`, [E]);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: E, invoiceId: inv }, deps)).toEqual({ ok: false, code: "issuer_unverified" });
    // BAJO (a): verificada pero sin certificado vigente (borrado o caducado) tampoco.
    await db.query(`update public.verifactu_chains set verified_at = now() where issuer_nif = '00000004G'`);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: E, invoiceId: inv }, deps)).toEqual({ ok: false, code: "issuer_unverified" });
    await addCertificate(E, "00000004G");
    await db.query(`update public.verifactu_certificates set not_after = now() - interval '1 second' where owner_id = $1`, [E]);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: E, invoiceId: inv }, deps)).toEqual({ ok: false, code: "issuer_unverified" });
    expect(await asService(`select 1 from public.verifactu_records where issuer_nif = '00000004G'`)).toEqual([]);
  });

  it("MEDIO 3: una factura encadenada anulada sigue ocupando su número; dos altas no comparten identificador", async () => {
    const inv = await issued(A, { series: "K", number: "1" });
    expect(await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps)).toMatchObject({ ok: true });
    expect(await voidRegisteredInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps)).toMatchObject({ ok: true });
    await expect(issued(A, { series: "K", number: "1", nif: "00000000T" })).rejects.toThrow(/number_taken_by_registered/);
    await expect(issued(A, { series: " K ", number: "1" })).rejects.toThrow(/number_taken_by_registered/);
    const idx = await db.query<{ indexdef: string }>(`select indexdef from pg_indexes where indexname = 'verifactu_records_alta_id_uidx'`);
    expect(idx.rows[0]?.indexdef).toMatch(/UNIQUE.*\(issuer_nif, num_serie, fecha_expedicion\).*kind = 'alta'/);
  });

  it("MEDIO 3: una serie con «-» no se registra (NumSerieFactura sería ambiguo)", async () => {
    const inv = await issued(A, { series: "K-2", number: "1" });
    expect(await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: inv }, deps)).toEqual({ ok: false, code: "invalid_record:invalid_series", field: "series" });
  });

  it("MEDIO 4: no se anula si el trimestre ya está presentado", async () => {
    const inv = await issued(B);
    expect(await registerIssuedInvoice(pgStore(), { ownerId: B, invoiceId: inv }, deps)).toMatchObject({ ok: true });
    const [y, mo] = TODAY.split("-").map(Number);
    await db.query(`insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at, receipt_csv) values ($1, '303', $2, $3, 'filed', '{}', 'v1', now(), now(), 'CSVPRUEBA0000001')`, [B, y, `${Math.ceil(mo / 3)}T`]);
    expect(await voidRegisteredInvoice(pgStore(), { ownerId: B, invoiceId: inv }, deps)).toEqual({ ok: false, code: "period_filed" });
    const [i] = await asService<{ status: string }>(`select status from public.invoices where id = $1`, [inv]);
    expect(i.status).toBe("confirmed");
  });

  it("MEDIO 5: no hay índice general que pueda fallar con datos existentes; el alta exige número único", async () => {
    expect((await db.query(`select 1 from pg_indexes where indexname = 'invoices_issued_number_uidx'`)).rows).toEqual([]);
    const first = await issued(A, { series: "W", number: "1" });
    await issued(A, { series: "W", number: "1", nif: "00000000T" }); // repetida y sin registrar (como en una importación)
    expect(await registerIssuedInvoice(pgStore(), { ownerId: A, invoiceId: first }, deps)).toEqual({ ok: false, code: "number_not_unique" });
  });
});
