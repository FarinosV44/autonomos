/**
 * Registro VERI*FACTU de una factura emitida (fase 1: se genera y se guarda; NO se envía a la AEAT).
 *
 * El eslabón se añade con comparar y cambiar: se lee la cabeza de la cadena del NIF, se construye el registro sobre ella con el
 * núcleo puro (src/lib/verifactu) y se guarda con verifactu_append_record, que bloquea la cabeza y rechaza con chain_conflict si
 * otra emisión se adelantó. Entonces se vuelve a leer la cabeza y se reconstruye el registro (con un instante nuevo): dos emisiones
 * a la vez nunca comparten huella anterior. La base de datos vuelve a comprobar la huella y que el registro dice lo mismo que la
 * factura (migración 20261203000100).
 *
 * Autorización: `ownerId` sale SIEMPRE de la sesión del servidor, nunca del cliente. La factura debe ser de ese titular.
 * Los importes no se calculan aquí: base y cuota vienen de la fila de `invoices` (calculadas por src/lib/invoice-row.ts).
 */
import {
  VERIFACTU_CORE_VERSION,
  VerifactuError,
  aeatDateToIso,
  buildRegistroAlta,
  buildRegistroAnulacion,
  hashInputOf,
  isoDateToAeat,
  numSerieFactura,
  previousHashOf,
  qrUrl,
  registroXml,
  type AeatEnvironment,
  type CausaExencion,
  type ChainLink,
  type DesgloseLinea,
  type Registro,
  type SistemaInformatico,
} from "@/lib/verifactu";

/** Columnas de `invoices` que necesita el registro. */
export interface InvoiceForVerifactu {
  id: string;
  owner_id: string;
  direction: "issued" | "received";
  status: "draft" | "confirmed" | "void";
  series: string | null;
  number: string | null;
  issue_date: string;
  counterparty_name: string | null;
  counterparty_tax_id: string | null;
  concept: string | null;
  base_cents: number;
  vat_rate: number;
  vat_cents: number;
  is_rectifying: boolean | null;
  vf_hash: string | null;
  /** Fecha de la operación si difiere de la expedición (aaaa-mm-dd; migración 20261203000300). */
  operation_date?: string | null;
  /** Por qué una factura al 0 % no lleva IVA (emisión desde la app): E1 exenta, N1 no sujeta. */
  vat_zero_reason?: "E1" | "N1" | null;
}

export interface ChainHead {
  issuer_nif: string;
  owner_id: string | null;
  last_seq: number;
  last_hash: string | null;
  last_num_serie: string | null;
  last_fecha_expedicion: string | null;
}

export interface AppendArgs {
  p_owner: string;
  p_invoice_id: string;
  p_kind: "alta" | "anulacion";
  p_issuer_nif: string;
  p_expected_seq: number;
  p_prev_hash: string | null;
  p_hash: string;
  p_hash_input: string;
  p_num_serie: string;
  p_fecha_expedicion: string;
  p_tipo_factura: "F1" | "F2" | null;
  p_cuota_total_cents: number | null;
  p_importe_total_cents: number | null;
  p_generated_at_text: string;
  p_xml: string;
  p_core_version: string;
}

/** Rechazos de verifactu_append_record que el servidor distingue (los demás: rejected). */
export type AppendFailure =
  | "chain_conflict"
  | "issuer_taken"
  | "issuer_unverified"
  | "already_registered"
  | "already_voided"
  | "period_filed"
  | "number_not_unique"
  /** generated_before_previous: la hora del registro es anterior a la del eslabón previo. */
  | "clock_behind"
  | "rejected";

export type AppendResult = { ok: true; recordId: string; chainSeq: number } | { ok: false; reason: AppendFailure };

export interface StoredRecord {
  id: string;
  hash: string;
  chain_seq: number;
  /** Identificador de la factura tal como quedó en el registro (la anulación usa el del alta). */
  issuer_nif: string;
  num_serie: string;
  /** aaaa-mm-dd */
  fecha_expedicion: string;
}

/** Acceso a datos (con service_role). En pruebas, un doble en memoria. */
export interface VerifactuStore {
  loadInvoice(invoiceId: string): Promise<InvoiceForVerifactu | null>;
  /** NIF y nombre del perfil del titular. */
  loadIssuer(ownerId: string): Promise<{ tax_id: string | null; full_name: string | null } | null>;
  chainHead(issuerNif: string): Promise<ChainHead | null>;
  findRecord(invoiceId: string, kind: "alta" | "anulacion"): Promise<StoredRecord | null>;
  append(args: AppendArgs): Promise<AppendResult>;
}

export interface VerifactuDeps {
  /** Reloj inyectable: instante de generación del registro. */
  now: () => Date;
  /** Datos del sistema informático y su productor (configuración). null si faltan: no se genera nada. */
  sif: SistemaInformatico | null;
  /** Entorno de la URL del QR. */
  environment: AeatEnvironment;
  /** Intentos ante chain_conflict (por defecto 5). */
  maxAttempts?: number;
}

/** Cómo se califica una factura al 0 % de IVA (el esquema de facturas no lo guarda: lo dice quien emite). */
export type ZeroRateTreatment = { kind: "exenta"; causa: CausaExencion } | { kind: "no_sujeta"; causa: "N1" | "N2" } | { kind: "tipo_cero" };

export interface RegisterInput {
  ownerId: string;
  invoiceId: string;
  /** F1 por defecto; F2 (simplificada) sin destinatario. */
  tipoFactura?: "F1" | "F2";
  /** Obligatorio si la factura tiene IVA 0 %. */
  zeroRate?: ZeroRateTreatment;
}

export type VerifactuErrorCodeServer =
  | "sif_not_configured"
  | "invoice_not_found"
  | "not_issued"
  | "not_confirmed"
  | "number_missing"
  | "rectifying_unsupported"
  | "issuer_tax_id_missing"
  | "issuer_name_missing"
  | "description_missing"
  | "recipient_missing"
  | "zero_rate_treatment_required"
  | "not_registered"
  | "issuer_taken"
  | "issuer_unverified"
  | "period_filed"
  | "number_not_unique"
  | "clock_behind"
  | "chain_busy"
  | "store_rejected"
  | `invalid_record:${string}`;

export type RegisterResult =
  | { ok: true; recordId: string | null; hash: string; chainSeq: number; alreadyDone: boolean; qrUrl?: string }
  | { ok: false; code: VerifactuErrorCodeServer; field?: string };

const fail = (code: VerifactuErrorCodeServer, field?: string): RegisterResult => ({ ok: false, code, ...(field ? { field } : {}) });

function linkFromHead(head: ChainHead | null): ChainLink | null {
  if (!head || head.last_seq === 0 || !head.last_hash || !head.last_num_serie || !head.last_fecha_expedicion) return null;
  return { IDEmisorFactura: head.issuer_nif, NumSerieFactura: head.last_num_serie, FechaExpedicionFactura: isoDateToAeat(head.last_fecha_expedicion), Huella: head.last_hash };
}

function desgloseOf(inv: InvoiceForVerifactu, zeroRate: ZeroRateTreatment | undefined): DesgloseLinea | null {
  if (Number(inv.vat_rate) > 0) return { tipo: "S1", tipoImpositivo: Number(inv.vat_rate), baseCents: inv.base_cents, cuotaCents: inv.vat_cents };
  if (!zeroRate) return null;
  if (zeroRate.kind === "exenta") return { tipo: "exenta", causa: zeroRate.causa, baseCents: inv.base_cents };
  if (zeroRate.kind === "no_sujeta") return { tipo: zeroRate.causa, baseCents: inv.base_cents };
  return { tipo: "S1", tipoImpositivo: 0, baseCents: inv.base_cents, cuotaCents: inv.vat_cents };
}

/** Datos comunes: factura del titular, emitida y confirmada, con número; NIF y nombre del emisor. */
type Context = { ok: false; error: RegisterResult } | { ok: true; inv: InvoiceForVerifactu; issuer: { tax_id: string; full_name: string | null } };

async function loadContext(store: VerifactuStore, ownerId: string, invoiceId: string, needIssuer = true): Promise<Context> {
  const inv = await store.loadInvoice(invoiceId);
  // Una factura de otro titular responde igual que una inexistente: no se revela que existe.
  if (!inv || inv.owner_id !== ownerId) return { ok: false, error: fail("invoice_not_found") };
  if (inv.direction !== "issued") return { ok: false, error: fail("not_issued") };
  if (inv.status !== "confirmed") return { ok: false, error: fail("not_confirmed") };
  if (!inv.number?.trim()) return { ok: false, error: fail("number_missing") };
  if (!needIssuer) return { ok: true, inv, issuer: { tax_id: "", full_name: null } };
  const issuer = await store.loadIssuer(ownerId);
  if (!issuer?.tax_id) return { ok: false, error: fail("issuer_tax_id_missing") };
  return { ok: true, inv, issuer: { tax_id: issuer.tax_id, full_name: issuer.full_name } };
}

/**
 * Bucle de comparar y cambiar: lee la cabeza, construye el registro y lo guarda; ante chain_conflict, repite. Devuelve el
 * registro guardado o el error.
 */
async function appendWithRetry(
  store: VerifactuStore,
  deps: VerifactuDeps,
  issuerNif: string,
  build: (previous: ChainLink | null, generatedAt: Date) => Registro,
  toArgs: (r: Registro, expectedSeq: number) => AppendArgs,
): Promise<{ ok: true; record: Registro; recordId: string; chainSeq: number } | { ok: false; result: RegisterResult }> {
  const attempts = Math.max(1, deps.maxAttempts ?? 5);
  let clockRetried = false;
  for (let i = 0; i < attempts; i++) {
    const head = await store.chainHead(issuerNif);
    let record: Registro;
    try {
      record = build(linkFromHead(head), deps.now());
    } catch (e) {
      if (e instanceof VerifactuError) return { ok: false, result: fail(`invalid_record:${e.code}`, e.field) };
      throw e;
    }
    const res = await store.append(toArgs(record, head?.last_seq ?? 0));
    if (res.ok) return { ok: true, record, recordId: res.recordId, chainSeq: res.chainSeq };
    if (res.reason === "chain_conflict") continue;
    // La hora quedó por detrás de la del eslabón previo (relojes de dos servidores): un solo reintento con hora nueva.
    if (res.reason === "clock_behind" && !clockRetried) {
      clockRetried = true;
      i--;
      continue;
    }
    if (res.reason === "issuer_taken" || res.reason === "issuer_unverified" || res.reason === "period_filed" || res.reason === "number_not_unique" || res.reason === "clock_behind") {
      return { ok: false, result: fail(res.reason) };
    }
    // already_registered / already_voided / rejected: quien llama mira si otra petición ya lo registró (idempotencia).
    return { ok: false, result: fail("store_rejected") };
  }
  return { ok: false, result: fail("chain_busy") };
}

/**
 * Genera y guarda el registro de ALTA de una factura emitida y confirmada. Idempotente: si ya tiene alta, devuelve la existente
 * (alreadyDone) sin crear otra.
 */
export async function registerIssuedInvoice(store: VerifactuStore, input: RegisterInput, deps: VerifactuDeps): Promise<RegisterResult> {
  if (!deps.sif) return fail("sif_not_configured");
  const ctx = await loadContext(store, input.ownerId, input.invoiceId);
  if (!ctx.ok) return ctx.error;
  const { inv, issuer } = ctx;

  const existing = await store.findRecord(inv.id, "alta");
  if (existing) return { ok: true, recordId: existing.id, hash: existing.hash, chainSeq: existing.chain_seq, alreadyDone: true };
  if (inv.vf_hash) return fail("store_rejected"); // encadenada fuera de este flujo: no se toca

  if (inv.is_rectifying) return fail("rectifying_unsupported");
  if (!issuer.full_name?.trim()) return fail("issuer_name_missing");
  if (!inv.concept?.trim()) return fail("description_missing");
  const tipo = input.tipoFactura ?? "F1";
  if (tipo === "F1" && (!inv.counterparty_tax_id?.trim() || !inv.counterparty_name?.trim())) return fail("recipient_missing");
  // Sin indicación expresa, la causa guardada en la factura al emitirla (así el reintento registra lo mismo).
  const stored: ZeroRateTreatment | undefined =
    inv.vat_zero_reason === "E1" ? { kind: "exenta", causa: "E1" } : inv.vat_zero_reason === "N1" ? { kind: "no_sujeta", causa: "N1" } : undefined;
  const linea = desgloseOf(inv, input.zeroRate ?? stored);
  if (!linea) return fail("zero_rate_treatment_required");

  let numSerie: string;
  try {
    numSerie = numSerieFactura(inv.series, inv.number);
  } catch (e) {
    if (e instanceof VerifactuError) return fail(`invalid_record:${e.code}`, e.field);
    throw e;
  }
  const sif = deps.sif;
  const out = await appendWithRetry(
    store,
    deps,
    issuer.tax_id,
    (previous, generatedAt) =>
      buildRegistroAlta(
        {
          emisor: { nif: issuer.tax_id, nombreRazon: issuer.full_name! },
          numSerieFactura: numSerie,
          fechaExpedicion: inv.issue_date,
          fechaOperacion: inv.operation_date ?? null,
          tipoFactura: tipo,
          descripcionOperacion: inv.concept!,
          destinatarios: tipo === "F1" ? [{ nombreRazon: inv.counterparty_name!, nif: inv.counterparty_tax_id! }] : [],
          desglose: [linea],
        },
        { previous, generatedAt, sistemaInformatico: sif },
      ),
    (r, expectedSeq) => {
      const a = r as Extract<Registro, { kind: "alta" }>;
      return {
        p_owner: inv.owner_id,
        p_invoice_id: inv.id,
        p_kind: "alta",
        p_issuer_nif: a.IDFactura.IDEmisorFactura,
        p_expected_seq: expectedSeq,
        p_prev_hash: previousHashOf(a),
        p_hash: a.Huella,
        p_hash_input: hashInputOf(a),
        p_num_serie: a.IDFactura.NumSerieFactura,
        p_fecha_expedicion: aeatDateToIso(a.IDFactura.FechaExpedicionFactura),
        p_tipo_factura: a.TipoFactura,
        p_cuota_total_cents: inv.vat_cents,
        p_importe_total_cents: inv.base_cents + inv.vat_cents,
        p_generated_at_text: a.FechaHoraHusoGenRegistro,
        p_xml: registroXml(a),
        p_core_version: VERIFACTU_CORE_VERSION,
      };
    },
  );
  if (!out.ok) {
    // Otra petición registró la misma factura a la vez: devolver la suya (idempotencia).
    const again = await store.findRecord(inv.id, "alta");
    if (again) return { ok: true, recordId: again.id, hash: again.hash, chainSeq: again.chain_seq, alreadyDone: true };
    return out.result;
  }
  const alta = out.record as Extract<Registro, { kind: "alta" }>;
  return { ok: true, recordId: out.recordId, hash: alta.Huella, chainSeq: out.chainSeq, alreadyDone: false, qrUrl: qrUrl(alta, deps.environment) };
}

/** Genera y guarda el registro de ANULACIÓN de una factura ya registrada (y la marca como anulada). Idempotente. */
export async function voidRegisteredInvoice(store: VerifactuStore, input: { ownerId: string; invoiceId: string }, deps: VerifactuDeps): Promise<RegisterResult> {
  if (!deps.sif) return fail("sif_not_configured");
  const existing = await store.findRecord(input.invoiceId, "anulacion");
  if (existing) {
    const inv = await store.loadInvoice(input.invoiceId);
    if (!inv || inv.owner_id !== input.ownerId) return fail("invoice_not_found");
    return { ok: true, recordId: existing.id, hash: existing.hash, chainSeq: existing.chain_seq, alreadyDone: true };
  }
  // El NIF del perfil no cuenta: la anulación identifica la factura con los datos de SU registro de alta (y va a esa cadena).
  const ctx = await loadContext(store, input.ownerId, input.invoiceId, false);
  if (!ctx.ok) return ctx.error;
  const { inv } = ctx;
  const alta = await store.findRecord(inv.id, "alta");
  if (!alta || !inv.vf_hash) return fail("not_registered");
  const sif = deps.sif;
  const out = await appendWithRetry(
    store,
    deps,
    alta.issuer_nif,
    (previous, generatedAt) =>
      buildRegistroAnulacion({ emisorNif: alta.issuer_nif, numSerieFactura: alta.num_serie, fechaExpedicion: alta.fecha_expedicion }, { previous, generatedAt, sistemaInformatico: sif }),
    (r, expectedSeq) => {
      const a = r as Extract<Registro, { kind: "anulacion" }>;
      return {
        p_owner: inv.owner_id,
        p_invoice_id: inv.id,
        p_kind: "anulacion",
        p_issuer_nif: a.IDFactura.IDEmisorFacturaAnulada,
        p_expected_seq: expectedSeq,
        p_prev_hash: previousHashOf(a),
        p_hash: a.Huella,
        p_hash_input: hashInputOf(a),
        p_num_serie: a.IDFactura.NumSerieFacturaAnulada,
        p_fecha_expedicion: aeatDateToIso(a.IDFactura.FechaExpedicionFacturaAnulada),
        p_tipo_factura: null,
        p_cuota_total_cents: null,
        p_importe_total_cents: null,
        p_generated_at_text: a.FechaHoraHusoGenRegistro,
        p_xml: registroXml(a),
        p_core_version: VERIFACTU_CORE_VERSION,
      };
    },
  );
  if (!out.ok) {
    const again = await store.findRecord(inv.id, "anulacion");
    if (again) return { ok: true, recordId: again.id, hash: again.hash, chainSeq: again.chain_seq, alreadyDone: true };
    return out.result;
  }
  return { ok: true, recordId: out.recordId, hash: out.record.Huella, chainSeq: out.chainSeq, alreadyDone: false };
}
