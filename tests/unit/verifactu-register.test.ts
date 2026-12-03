/**
 * registerIssuedInvoice / voidRegisteredInvoice con dobles en memoria: comparar y cambiar ante emisiones simultáneas, reintentos
 * agotados, idempotencia, reloj inyectado y validaciones previas. El almacén de Supabase (store.ts) se prueba con el cliente
 * simulado: traduce los errores de verifactu_append_record. La parte SQL real está en rls-verifactu.test.ts (PGlite).
 */
import { describe, expect, it } from "vitest";
import { buildRegistroAlta, chainLinkOf, sha256Upper, type SistemaInformatico } from "@/lib/verifactu";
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
import { supabaseVerifactuStore } from "@/server/verifactu/store";
import { sifFromEnv, aeatEnvironmentFromEnv } from "@/server/verifactu/config";
import { FakeDb } from "./helpers/fake-supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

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
const OWNER = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
const NOW = new Date("2026-12-03T09:00:00Z");

const invoice = (id: string, o: Partial<InvoiceForVerifactu> = {}): InvoiceForVerifactu => ({
  id,
  owner_id: OWNER,
  direction: "issued",
  status: "confirmed",
  series: "A",
  number: id,
  issue_date: "2026-12-02",
  counterparty_name: "Cliente de Prueba SL",
  counterparty_tax_id: "12345678Z",
  concept: "Servicios",
  base_cents: 100_000,
  vat_rate: 21,
  vat_cents: 21_000,
  is_rectifying: false,
  vf_hash: null,
  ...o,
});

/** Almacén en memoria con la misma semántica de comparar y cambiar que verifactu_append_record. */
class MemoryStore implements VerifactuStore {
  invoices = new Map<string, InvoiceForVerifactu>();
  heads = new Map<string, ChainHead>();
  records: (AppendArgs & { id: string; seq: number })[] = [];
  appendCalls = 0;
  /** Se ejecuta (una vez por llamada) justo antes de guardar: permite colar otra emisión. */
  gate: (() => Promise<void>) | null = null;
  constructor(public issuer: { tax_id: string | null; full_name: string | null } = { tax_id: "89890001K", full_name: "Emisor de Prueba" }) {}
  async loadInvoice(id: string) {
    return this.invoices.get(id) ?? null;
  }
  async loadIssuer() {
    return this.issuer;
  }
  async chainHead(nif: string) {
    const h = this.heads.get(nif);
    return h ? { ...h } : null;
  }
  async findRecord(invoiceId: string, kind: "alta" | "anulacion"): Promise<StoredRecord | null> {
    const r = this.records.find((x) => x.p_invoice_id === invoiceId && x.p_kind === kind);
    return r ? { id: r.id, hash: r.p_hash, chain_seq: r.seq, issuer_nif: r.p_issuer_nif, num_serie: r.p_num_serie, fecha_expedicion: r.p_fecha_expedicion } : null;
  }
  async append(a: AppendArgs): Promise<AppendResult> {
    this.appendCalls++;
    const g = this.gate;
    this.gate = null;
    if (g) await g();
    const head = this.heads.get(a.p_issuer_nif) ?? { issuer_nif: a.p_issuer_nif, owner_id: a.p_owner, last_seq: 0, last_hash: null, last_num_serie: null, last_fecha_expedicion: null };
    if (head.owner_id && head.owner_id !== a.p_owner) return { ok: false, reason: "issuer_taken" };
    if (this.records.some((r) => r.p_invoice_id === a.p_invoice_id && r.p_kind === a.p_kind)) return { ok: false, reason: a.p_kind === "alta" ? "already_registered" : "already_voided" };
    if (head.last_seq !== a.p_expected_seq || head.last_hash !== a.p_prev_hash) return { ok: false, reason: "chain_conflict" };
    if (sha256Upper(a.p_hash_input) !== a.p_hash) return { ok: false, reason: "rejected" };
    const seq = head.last_seq + 1;
    const id = `rec-${seq}`;
    this.records.push({ ...a, id, seq });
    this.heads.set(a.p_issuer_nif, { ...head, last_seq: seq, last_hash: a.p_hash, last_num_serie: a.p_num_serie, last_fecha_expedicion: a.p_fecha_expedicion });
    const inv = this.invoices.get(a.p_invoice_id)!;
    if (a.p_kind === "alta") inv.vf_hash = a.p_hash;
    else inv.status = "void";
    return { ok: true, recordId: id, chainSeq: seq };
  }
}

const deps = (o: Partial<Parameters<typeof registerIssuedInvoice>[2]> = {}) => ({ now: () => NOW, sif: SIF, environment: "preproduction" as const, ...o });

describe("registerIssuedInvoice", () => {
  it("guarda el primer registro con el instante del reloj inyectado y devuelve la URL del QR", async () => {
    const s = new MemoryStore();
    s.invoices.set("1", invoice("1"));
    const res = await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps());
    expect(res).toMatchObject({ ok: true, chainSeq: 1, alreadyDone: false });
    expect(res.ok && res.qrUrl).toBe("https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=89890001K&numserie=A-1&fecha=02-12-2026&importe=1210.00");
    const a = s.records[0];
    expect(a.p_generated_at_text).toBe("2026-12-03T10:00:00+01:00");
    expect(a.p_expected_seq).toBe(0);
    expect(a.p_prev_hash).toBeNull();
    expect(a.p_importe_total_cents).toBe(121_000);
    expect(a.p_fecha_expedicion).toBe("2026-12-02");
    // El registro guardado es el que construye el núcleo puro con los mismos datos.
    const expected = buildRegistroAlta(
      { emisor: { nif: "89890001K", nombreRazon: "Emisor de Prueba" }, numSerieFactura: "A-1", fechaExpedicion: "2026-12-02", tipoFactura: "F1", descripcionOperacion: "Servicios", destinatarios: [{ nombreRazon: "Cliente de Prueba SL", nif: "12345678Z" }], desglose: [{ tipo: "S1", tipoImpositivo: 21, baseCents: 100_000, cuotaCents: 21_000 }] },
      { previous: null, generatedAt: NOW, sistemaInformatico: SIF },
    );
    expect(a.p_hash).toBe(expected.Huella);
  });

  it("dos emisiones simultáneas: no comparten huella anterior; la tardía reintenta sobre la nueva cabeza", async () => {
    const s = new MemoryStore();
    s.invoices.set("1", invoice("1"));
    s.invoices.set("2", invoice("2"));
    // La emisión 1 lee la cabeza vacía; antes de que guarde, la 2 se registra entera.
    s.gate = async () => {
      const r2 = await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "2" }, deps());
      expect(r2).toMatchObject({ ok: true, chainSeq: 1 });
    };
    const r1 = await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps());
    expect(r1).toMatchObject({ ok: true, chainSeq: 2 });
    expect(s.records.map((r) => r.p_invoice_id)).toEqual(["2", "1"]);
    expect(s.records[1].p_prev_hash).toBe(s.records[0].p_hash);
    expect(s.appendCalls).toBe(3); // 1 (conflicto) + 2 + 1 (reintento)
  });

  it("también con Promise.all: cadena lineal y huellas anteriores únicas", async () => {
    const s = new MemoryStore();
    const ids = ["1", "2", "3", "4", "5"];
    for (const id of ids) s.invoices.set(id, invoice(id));
    const out = await Promise.all(ids.map((id) => registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: id }, deps({ maxAttempts: 10 }))));
    expect(out.every((r) => r.ok)).toBe(true);
    expect(s.records.map((r) => r.seq)).toEqual([1, 2, 3, 4, 5]);
    for (let i = 1; i < s.records.length; i++) expect(s.records[i].p_prev_hash).toBe(s.records[i - 1].p_hash);
    expect(new Set(s.records.map((r) => r.p_prev_hash)).size).toBe(5);
  });

  it("si la cadena no deja de moverse, se rinde con chain_busy sin guardar nada propio", async () => {
    const s = new MemoryStore();
    s.invoices.set("1", invoice("1"));
    s.append = async () => ({ ok: false, reason: "chain_conflict" });
    expect(await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps({ maxAttempts: 3 }))).toEqual({ ok: false, code: "chain_busy" });
  });

  it("idempotente: una factura ya registrada devuelve su registro", async () => {
    const s = new MemoryStore();
    s.invoices.set("1", invoice("1"));
    await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps());
    const again = await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps());
    expect(again).toEqual({ ok: true, recordId: "rec-1", hash: s.records[0].p_hash, chainSeq: 1, alreadyDone: true });
    expect(s.records).toHaveLength(1);
  });

  it("autoriza por titular y valida la factura antes de construir nada", async () => {
    const s = new MemoryStore();
    const cases: [Partial<InvoiceForVerifactu>, string][] = [
      [{ owner_id: OTHER }, "invoice_not_found"],
      [{ direction: "received" }, "not_issued"],
      [{ status: "draft" }, "not_confirmed"],
      [{ number: " " }, "number_missing"],
      [{ is_rectifying: true }, "rectifying_unsupported"],
      [{ concept: null }, "description_missing"],
      [{ counterparty_tax_id: null }, "recipient_missing"],
      [{ vat_rate: 0, vat_cents: 0 }, "zero_rate_treatment_required"],
      [{ number: "Nº 1" }, "invalid_record:invalid_num_serie"],
      [{ issue_date: "2027-01-01" }, "invalid_record:date_in_future"],
      [{ counterparty_tax_id: "X0000000A" }, "invalid_record:invalid_nif"],
    ];
    for (const [over, code] of cases) {
      s.invoices.set("x", invoice("x", over));
      const r = await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "x" }, deps());
      expect(r.ok ? "ok" : r.code).toBe(code);
    }
    expect(s.appendCalls).toBe(0);
    expect(await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "nope" }, deps())).toEqual({ ok: false, code: "invoice_not_found" });
    expect(await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "x" }, deps({ sif: null }))).toEqual({ ok: false, code: "sif_not_configured" });
    const noNif = new MemoryStore({ tax_id: null, full_name: "Emisor" });
    noNif.invoices.set("x", invoice("x"));
    expect(await registerIssuedInvoice(noNif, { ownerId: OWNER, invoiceId: "x" }, deps())).toEqual({ ok: false, code: "issuer_tax_id_missing" });
    const noName = new MemoryStore({ tax_id: "89890001K", full_name: " " });
    noName.invoices.set("x", invoice("x"));
    expect(await registerIssuedInvoice(noName, { ownerId: OWNER, invoiceId: "x" }, deps())).toEqual({ ok: false, code: "issuer_name_missing" });
  });

  it("IVA 0 %: exenta, no sujeta o tipo cero, según lo indique quien emite", async () => {
    const s = new MemoryStore();
    s.invoices.set("e", invoice("e", { vat_rate: 0, vat_cents: 0 }));
    expect(await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "e", zeroRate: { kind: "exenta", causa: "E1" } }, deps())).toMatchObject({ ok: true });
    expect(s.records[0].p_xml).toContain("<sf:OperacionExenta>E1</sf:OperacionExenta><sf:BaseImponibleOimporteNoSujeto>1000.00</sf:BaseImponibleOimporteNoSujeto></sf:DetalleDesglose>");
    expect(s.records[0].p_cuota_total_cents).toBe(0);
  });

  it("F2 sin destinatario", async () => {
    const s = new MemoryStore();
    s.invoices.set("s", invoice("s", { counterparty_tax_id: null, counterparty_name: null, base_cents: 1_000, vat_cents: 210 }));
    expect(await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "s", tipoFactura: "F2" }, deps())).toMatchObject({ ok: true });
    expect(s.records[0].p_tipo_factura).toBe("F2");
    expect(s.records[0].p_xml).not.toContain("Destinatarios");
  });

  it("NIF en uso por otro titular: issuer_taken", async () => {
    const s = new MemoryStore();
    s.heads.set("89890001K", { issuer_nif: "89890001K", owner_id: OTHER, last_seq: 0, last_hash: null, last_num_serie: null, last_fecha_expedicion: null });
    s.invoices.set("1", invoice("1"));
    expect(await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps())).toEqual({ ok: false, code: "issuer_taken" });
  });
});

describe("revisión independiente de b095a70 (servidor)", () => {
  it("ALTO 1: la anulación usa NIF, serie-número y fecha del registro de alta, no el NIF actual del perfil", async () => {
    const s = new MemoryStore();
    s.invoices.set("1", invoice("1"));
    await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps());
    s.issuer = { tax_id: "12345678Z", full_name: "Emisor de Prueba" };
    expect(await voidRegisteredInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps({ now: () => new Date(NOW.getTime() + 1000) }))).toMatchObject({ ok: true });
    expect(s.records[1]).toMatchObject({ p_issuer_nif: "89890001K", p_num_serie: "A-1", p_fecha_expedicion: "2026-12-02" });
  });

  it("ALTO 2, MEDIO 4 y numeración: códigos explícitos de la base de datos", async () => {
    for (const reason of ["issuer_unverified", "period_filed", "number_not_unique"] as const) {
      const s = new MemoryStore();
      s.invoices.set("1", invoice("1"));
      s.append = async () => ({ ok: false, reason });
      expect(await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps())).toEqual({ ok: false, code: reason });
    }
  });

  it("BAJO: hora anterior a la del eslabón previo → un reintento con hora nueva; si persiste, error explícito", async () => {
    const s = new MemoryStore();
    s.invoices.set("1", invoice("1"));
    const real = s.append.bind(s);
    let calls = 0;
    s.append = async (a) => (++calls === 1 ? { ok: false, reason: "clock_behind" } : real(a));
    let t = NOW.getTime();
    expect(await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps({ now: () => new Date((t += 1000)) }))).toMatchObject({ ok: true });
    expect(calls).toBe(2);
    const s2 = new MemoryStore();
    s2.invoices.set("1", invoice("1"));
    let n = 0;
    s2.append = async () => (n++, { ok: false, reason: "clock_behind" });
    expect(await registerIssuedInvoice(s2, { ownerId: OWNER, invoiceId: "1" }, deps())).toEqual({ ok: false, code: "clock_behind" });
    expect(n).toBe(2);
  });

  it("MEDIO 3: una serie con «-» no se registra", async () => {
    const s = new MemoryStore();
    s.invoices.set("1", invoice("1", { series: "A-B" }));
    expect(await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps())).toEqual({ ok: false, code: "invalid_record:invalid_series", field: "series" });
  });
});

describe("voidRegisteredInvoice", () => {
  it("anula una factura registrada encadenando con la cabeza y es idempotente", async () => {
    const s = new MemoryStore();
    s.invoices.set("1", invoice("1"));
    s.invoices.set("2", invoice("2"));
    await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps());
    await registerIssuedInvoice(s, { ownerId: OWNER, invoiceId: "2" }, deps());
    const later = new Date(NOW.getTime() + 60_000);
    const res = await voidRegisteredInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps({ now: () => later }));
    expect(res).toMatchObject({ ok: true, chainSeq: 3, alreadyDone: false });
    const an = s.records[2];
    expect(an.p_kind).toBe("anulacion");
    expect(an.p_prev_hash).toBe(s.records[1].p_hash);
    expect(an.p_hash_input).toBe(`IDEmisorFacturaAnulada=89890001K&NumSerieFacturaAnulada=A-1&FechaExpedicionFacturaAnulada=02-12-2026&Huella=${s.records[1].p_hash}&FechaHoraHusoGenRegistro=2026-12-03T10:01:00+01:00`);
    expect(s.invoices.get("1")!.status).toBe("void");
    expect(await voidRegisteredInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps())).toMatchObject({ ok: true, alreadyDone: true, chainSeq: 3 });
    expect(await voidRegisteredInvoice(s, { ownerId: OTHER, invoiceId: "1" }, deps())).toEqual({ ok: false, code: "invoice_not_found" });
  });

  it("sin alta previa no hay anulación", async () => {
    const s = new MemoryStore();
    s.invoices.set("1", invoice("1"));
    expect(await voidRegisteredInvoice(s, { ownerId: OWNER, invoiceId: "1" }, deps())).toEqual({ ok: false, code: "not_registered" });
  });

  it("la cadena de una anulación sirve de eslabón al alta siguiente (chainLinkOf)", () => {
    const a = buildRegistroAlta(
      { emisor: { nif: "89890001K", nombreRazon: "E" }, numSerieFactura: "A-1", fechaExpedicion: "2026-12-02", tipoFactura: "F1", descripcionOperacion: "S", destinatarios: [{ nombreRazon: "C", nif: "12345678Z" }], desglose: [{ tipo: "S1", tipoImpositivo: 21, baseCents: 100, cuotaCents: 21 }] },
      { previous: null, generatedAt: NOW, sistemaInformatico: SIF },
    );
    expect(chainLinkOf(a).Huella).toBe(a.Huella);
  });
});

describe("almacén de Supabase", () => {
  const store = (db: FakeDb) => supabaseVerifactuStore(db as unknown as SupabaseClient);
  const args = { p_owner: OWNER } as AppendArgs;

  it("traduce los errores de verifactu_append_record", async () => {
    const cases: [string, string][] = [
      ["chain_conflict", "chain_conflict"],
      ['duplicate key value violates unique constraint "verifactu_records_seq_uq"', "chain_conflict"],
      ['duplicate key value violates unique constraint "verifactu_records_prev_uidx"', "chain_conflict"],
      ["issuer_taken", "issuer_taken"],
      ["already_registered", "already_registered"],
      ["hash_mismatch", "rejected"],
    ];
    for (const [message, reason] of cases) {
      const db = new FakeDb().on("verifactu_append_record", () => {
        throw new Error(message);
      });
      const original = console.error;
      console.error = () => {};
      try {
        expect(await store(db).append(args)).toEqual({ ok: false, reason });
      } finally {
        console.error = original;
      }
    }
  });

  it("devuelve id y secuencia del registro guardado", async () => {
    const db = new FakeDb().on("verifactu_append_record", () => [{ record_id: "r1", chain_seq: "7" }]);
    expect(await store(db).append(args)).toEqual({ ok: true, recordId: "r1", chainSeq: 7 });
  });
});

describe("configuración", () => {
  it("sin todos los datos del productor y del sistema no hay configuración (nada inventado)", () => {
    expect(sifFromEnv({} as NodeJS.ProcessEnv)).toBeNull();
    const env = {
      VERIFACTU_PRODUCER_NAME: "Productor de Pruebas SL",
      VERIFACTU_PRODUCER_NIF: "00000000T",
      VERIFACTU_SYSTEM_NAME: "Sistema",
      VERIFACTU_SYSTEM_ID: "AF",
      VERIFACTU_SYSTEM_VERSION: "1.0.0",
      VERIFACTU_INSTALLATION_NUMBER: "1",
    } as unknown as NodeJS.ProcessEnv;
    expect(sifFromEnv(env)).toMatchObject({ NIF: "00000000T", TipoUsoPosibleSoloVerifactu: "S" });
    expect(sifFromEnv({ ...env, VERIFACTU_SYSTEM_ID: " " })).toBeNull();
    expect(aeatEnvironmentFromEnv({} as NodeJS.ProcessEnv)).toBe("preproduction");
    expect(aeatEnvironmentFromEnv({ VERIFACTU_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toBe("production");
  });
});
