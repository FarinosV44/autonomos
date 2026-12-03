import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isoDateToAeat, VerifactuError, type AeatEnvironment } from "@/lib/verifactu";
import { createServiceClient } from "@/lib/supabase/server";
import { AEAT_VERIFACTU_ENDPOINTS, httpsTransport, TransportError, type Transport } from "./aeat-client";
import { certKeyFromEnv } from "./cert-crypto";
import { loadSigningCredentials, type SigningCredentials } from "./certificate";
import { aeatEnvironmentFromEnv } from "./config";
import { interpretResponse, soapEnvelope, TRANSIENT_FAULT_CODES, type AeatResponse, type RespuestaLinea } from "./soap";

/**
 * Remisión a la AEAT de los registros pendientes de un titular, en orden de cadena, firmada (TLS mutuo) con SU certificado.
 *
 *  1. verifactu_remission_claim bloquea la cadena (un solo envío a la vez), respeta TiempoEsperaEnvio (salvo con 1000 o más
 *     registros por enviar: art. 16.2 de la Orden HAC/1177/2024) y marca hasta 1000 registros 'sent', con un intento más.
 *  2. Se envía el sobre SOAP. Errores de red y respuestas 5xx/429 sin SOAP: reintentos con espera creciente.
 *  3. Respuesta de negocio: cada RespuestaLinea se empareja con su registro por operación + IDFactura. Correcto → accepted;
 *     AceptadoConErrores → accepted_with_errors (con código); Incorrecto → rejected (con código). Excepción: «3000 registro
 *     duplicado» con el duplicado en Correcta o AceptadaConErrores → accepted_unconfirmed («aceptado sin confirmar», sin CSV):
 *     no se reenvía ni queda rechazado; código 3000 si un envío anterior pudo llegar, 3000_no_prior si no nos consta (revisar).
 *  4. SOAP Fault (envío entero rechazado): los registros vuelven a 'pending' con el código (o siguen 'sent' si un envío anterior
 *     pudo llegar); espera larga si no es técnico. Sin respuesta tras los reintentos, o con una respuesta HTTP que no es SOAP:
 *     se quedan 'sent' (no se sabe si llegaron) y el siguiente envío lo aclara.
 *  5. Se libera la cadena con la espera que diga la AEAT (60 s si no la dice).
 * Un registro con resultado definitivo no se vuelve a tomar nunca (la base de datos lo impide: verifactu_remission_final).
 */

export interface ClaimedRecord {
  id: string;
  kind: "alta" | "anulacion";
  chainSeq: number;
  numSerie: string;
  /** aaaa-mm-dd */
  fechaExpedicion: string;
  xml: string;
  /** Estado antes de tomarlo: 'sent' = un envío anterior quedó sin respuesta. */
  priorStatus: string;
  attempts: number;
}

export type ClaimResult = { kind: "records"; records: ClaimedRecord[] } | { kind: "empty" | "wait" | "busy" | "no_certificate" | "unverified" };

/** accepted_unconfirmed: la AEAT dice que ya consta (3000 duplicado aceptado) pero no tenemos su CSV; no se reenvía. */
export type RemissionStatus = "pending" | "sent" | "accepted" | "accepted_with_errors" | "accepted_unconfirmed" | "rejected";

export interface RemissionOutcome {
  status: RemissionStatus;
  csv?: string | null;
  code?: string | null;
  description?: string | null;
}

export interface RemissionStore {
  /** Nombre o razón social del obligado (profiles.full_name). */
  issuerName(ownerId: string): Promise<string | null>;
  claim(ownerId: string, issuerNif: string, limit: number, leaseSeconds: number): Promise<ClaimResult>;
  /** Anota el resultado de un registro que está 'sent' (nunca toca uno con resultado definitivo). */
  saveOutcome(recordId: string, outcome: RemissionOutcome, at: Date): Promise<void>;
  release(ownerId: string, issuerNif: string, waitSeconds: number): Promise<void>;
}

export interface RemissionDeps {
  store: RemissionStore;
  credentials(ownerId: string): Promise<SigningCredentials | null>;
  transport: Transport;
  environment: AeatEnvironment;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  /** Intentos de transporte por envío (por defecto 3). */
  maxTransportAttempts?: number;
  /** Espera antes del primer reintento (por defecto 2 s; se dobla en cada uno). */
  retryBaseMs?: number;
  /** Lotes como máximo en una llamada (por defecto 10). */
  maxBatches?: number;
}

export interface RemissionSummary {
  sent: number;
  accepted: number;
  rejected: number;
  errors: number;
  /** «Aceptado sin confirmar» (3000 duplicado sin CSV): no se cuentan como aceptados. */
  unconfirmed: number;
}

export const BATCH_LIMIT = 1000;
export const DEFAULT_WAIT_SECONDS = 60;
/** Duración del bloqueo de la cadena mientras se envía: mayor que todos los intentos con su tiempo máximo. */
export const LEASE_SECONDS = 600;
const LONG_WAIT_SECONDS = 6 * 3600;

/** Espera tras un fallo: 5 min × 2^(intentos-1), hasta 6 h. */
export const backoffSeconds = (attempts: number) => Math.min(LONG_WAIT_SECONDS, 300 * 2 ** Math.max(0, Math.min(attempts - 1, 10)));

type SendResult =
  | { kind: "answer"; response: Exclude<AeatResponse, { kind: "unreadable" }>; transportAttempts: number }
  | { kind: "http_error"; status: number; transportAttempts: number }
  | { kind: "transport_failed"; code: string; transportAttempts: number };

async function sendWithRetry(deps: RemissionDeps, req: Parameters<Transport>[0]): Promise<SendResult> {
  const max = Math.max(1, deps.maxTransportAttempts ?? 3);
  const base = deps.retryBaseMs ?? 2_000;
  let last: SendResult = { kind: "transport_failed", code: "network", transportAttempts: 0 };
  for (let attempt = 1; attempt <= max; attempt++) {
    if (attempt > 1) await deps.sleep(base * 2 ** (attempt - 2));
    let res: { status: number; body: string };
    try {
      res = await deps.transport(req);
    } catch (e) {
      last = { kind: "transport_failed", code: e instanceof TransportError ? e.code : "network", transportAttempts: attempt };
      continue;
    }
    const response = interpretResponse(res.body);
    if (response.kind !== "unreadable") return { kind: "answer", response, transportAttempts: attempt };
    if (res.status >= 500 || res.status === 429 || res.status === 408) {
      last = { kind: "transport_failed", code: `http_${res.status}`, transportAttempts: attempt };
      continue;
    }
    return { kind: "http_error", status: res.status, transportAttempts: attempt };
  }
  return last;
}

const lineKey = (op: string, nif: string, numSerie: string, fecha: string) => `${op}|${nif}|${numSerie}|${fecha}`;

/** Resultado de un registro a partir de su línea de respuesta. */
export function outcomeOf(line: RespuestaLinea, csv: string | undefined, maybeSentBefore: boolean): RemissionOutcome {
  if (line.estado === "Correcto") return { status: "accepted", csv: csv ?? null, code: null, description: null };
  if (line.estado === "AceptadoConErrores") return { status: "accepted_with_errors", csv: csv ?? null, code: line.codigo ?? null, description: line.descripcion ?? null };
  const dup = line.duplicado;
  if (line.codigo === "3000" && dup && (dup.estado === "Correcta" || dup.estado === "AceptadaConErrores")) {
    // Ya consta en la AEAT, pero sin CSV nuestro no está confirmado que sea NUESTRO registro: «aceptado sin confirmar». No se
    // reenvía (la reclamación solo toma pending/sent) ni queda rechazado para siempre; se aclara con una consulta o a mano.
    const prefix = maybeSentBefore
      ? "Ya constaba en la AEAT, seguramente por un envío anterior que quedó sin respuesta; falta confirmarlo (sin CSV)."
      : "La AEAT dice que ya constaba, pero no nos consta un envío anterior: hay que revisarlo (sin CSV).";
    return {
      status: "accepted_unconfirmed",
      csv: null,
      code: !maybeSentBefore ? "3000_no_prior" : dup.estado === "Correcta" ? "3000" : (dup.codigo ?? "3000"),
      description: (prefix + (dup.descripcion ? " " + dup.descripcion : "")).slice(0, 500),
    };
  }
  return { status: "rejected", csv: null, code: line.codigo ?? null, description: line.descripcion ?? null };
}

/** Núcleo con dependencias inyectadas (pruebas con dobles). */
export async function submitPendingRecordsWith(deps: RemissionDeps, userId: string): Promise<RemissionSummary> {
  const totals: RemissionSummary = { sent: 0, accepted: 0, rejected: 0, errors: 0, unconfirmed: 0 };
  const creds = await deps.credentials(userId);
  if (!creds) return totals;
  const name = (await deps.store.issuerName(userId))?.trim();
  if (!name) return totals;
  const url = AEAT_VERIFACTU_ENDPOINTS[deps.environment];

  for (let batch = 0; batch < Math.max(1, deps.maxBatches ?? 10); batch++) {
    const claim = await deps.store.claim(userId, creds.nif, BATCH_LIMIT, LEASE_SECONDS);
    if (claim.kind !== "records" || claim.records.length === 0) break;
    const records = claim.records;
    const maxAttempts = Math.max(...records.map((r) => r.attempts));
    const putBack = async (status: RemissionStatus | ((r: ClaimedRecord) => RemissionStatus), code: string, description: string | null) => {
      for (const r of records) await deps.store.saveOutcome(r.id, { status: typeof status === "function" ? status(r) : status, code, description }, deps.now());
      totals.errors += records.length;
    };

    let body: string;
    try {
      body = soapEnvelope({ nombreRazon: name, nif: creds.nif }, records.map((r) => r.xml));
    } catch (e) {
      // Nombre u NIF del obligado no válidos para la cabecera: no se envía; hay que corregir el perfil.
      await putBack("pending", e instanceof VerifactuError ? `header_${e.code}` : "header_invalid", "La cabecera del envío no es válida (nombre o NIF del perfil).");
      await deps.store.release(userId, creds.nif, LONG_WAIT_SECONDS);
      break;
    }

    totals.sent += records.length;
    const res = await sendWithRetry(deps, { url, body, keyPem: creds.keyPem, certPem: creds.certPem });

    if (res.kind === "transport_failed") {
      // No se sabe si llegó: se quedan 'sent' y el próximo envío lo aclara (un duplicado aceptado cuenta como aceptado).
      await putBack("sent", res.code, "Sin respuesta de la AEAT; se reintentará.");
      await deps.store.release(userId, creds.nif, backoffSeconds(maxAttempts));
      console.error("[verifactu] remisión sin respuesta", { code: res.code });
      break;
    }
    if (res.kind === "http_error") {
      // Respuesta que no es SOAP: no se sabe si la AEAT lo registró, así que se quedan 'sent' (como sin respuesta), con espera larga.
      await putBack("sent", `http_${res.status}`, `La AEAT respondió con un error HTTP ${res.status}; se reintentará.`);
      await deps.store.release(userId, creds.nif, LONG_WAIT_SECONDS);
      console.error("[verifactu] remisión rechazada por HTTP", { code: `http_${res.status}` });
      break;
    }
    const answer = res.response;
    if (answer.kind === "fault") {
      // Envío rechazado entero (esquema, cabecera, certificado sin permiso o error técnico): ningún registro consta en la AEAT.
      const code = answer.code ?? `fault_${answer.faultcode || "unknown"}`;
      const transient = answer.code ? TRANSIENT_FAULT_CODES.has(answer.code) : answer.faultcode === "Server";
      // Si un envío anterior pudo llegar, se sigue marcando 'sent' para que un 3000 posterior se lea bien.
      const maybeEarlier = res.transportAttempts > 1;
      await putBack((r) => (maybeEarlier || r.priorStatus === "sent" ? "sent" : "pending"), code, answer.message || null);
      await deps.store.release(userId, creds.nif, transient ? backoffSeconds(maxAttempts) : LONG_WAIT_SECONDS);
      console.error("[verifactu] envío rechazado por la AEAT", { code });
      break;
    }

    const byKey = new Map<string, RespuestaLinea>();
    for (const l of answer.lineas) byKey.set(lineKey(l.operacion, l.nif, l.numSerie, l.fecha), l);
    for (const r of records) {
      const line = byKey.get(lineKey(r.kind === "alta" ? "Alta" : "Anulacion", creds.nif, r.numSerie, isoDateToAeat(r.fechaExpedicion)));
      if (!line) {
        await deps.store.saveOutcome(r.id, { status: "sent", code: "no_line", description: "La respuesta de la AEAT no incluye este registro; se reintentará." }, deps.now());
        totals.errors++;
        continue;
      }
      const outcome = outcomeOf(line, answer.csv, r.priorStatus === "sent" || res.transportAttempts > 1);
      await deps.store.saveOutcome(r.id, outcome, deps.now());
      if (outcome.status === "rejected") totals.rejected++;
      else if (outcome.status === "accepted_unconfirmed") totals.unconfirmed++;
      else totals.accepted++;
    }
    await deps.store.release(userId, creds.nif, answer.waitSeconds ?? DEFAULT_WAIT_SECONDS);
  }
  return totals;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Almacén con service_role
// ---------------------------------------------------------------------------------------------------------------------------

const CLAIM_ERRORS = [
  ["remission_wait", "wait"],
  ["remission_busy", "busy"],
  ["remission_no_certificate", "no_certificate"],
  ["remission_unverified", "unverified"],
] as const;

export function supabaseRemissionStore(db: SupabaseClient): RemissionStore {
  return {
    async issuerName(ownerId) {
      const { data, error } = await db.from("profiles").select("full_name").eq("id", ownerId).maybeSingle<{ full_name: string | null }>();
      if (error) throw new Error("verifactu: no se ha podido leer el perfil");
      return data?.full_name ?? null;
    },
    async claim(ownerId, issuerNif, limit, leaseSeconds) {
      const { data, error } = await db.rpc("verifactu_remission_claim", { p_owner: ownerId, p_issuer_nif: issuerNif, p_limit: limit, p_lease_seconds: leaseSeconds });
      if (error) {
        const hit = CLAIM_ERRORS.find(([m]) => (error.message ?? "").includes(m));
        if (hit) return { kind: hit[1] };
        throw new Error("verifactu: no se ha podido tomar el lote");
      }
      const rows = (data ?? []) as Array<{ record_id: string; kind: "alta" | "anulacion"; chain_seq: number; num_serie: string; fecha_expedicion: string; xml: string; prior_status: string; attempts: number }>;
      if (rows.length === 0) return { kind: "empty" };
      return {
        kind: "records",
        records: rows.map((r) => ({ id: r.record_id, kind: r.kind, chainSeq: Number(r.chain_seq), numSerie: r.num_serie, fechaExpedicion: r.fecha_expedicion, xml: r.xml, priorStatus: r.prior_status, attempts: Number(r.attempts) })),
      };
    },
    async saveOutcome(recordId, o, at) {
      const { error } = await db
        .from("verifactu_records")
        .update({ remission_status: o.status, remission_csv: o.csv ?? null, remission_error_code: o.code ?? null, remission_error: o.description ?? null, remission_updated_at: at.toISOString() })
        .eq("id", recordId)
        .eq("remission_status", "sent");
      if (error) throw new Error("verifactu: no se ha podido anotar la remisión");
    },
    async release(ownerId, issuerNif, waitSeconds) {
      const { error } = await db.rpc("verifactu_remission_release", { p_owner: ownerId, p_issuer_nif: issuerNif, p_wait_seconds: Math.round(waitSeconds) });
      if (error) throw new Error("verifactu: no se ha podido liberar la cadena");
    },
  };
}

/** Titulares con registros sin resultado y certificado vigente (para el cron). */
export async function ownersWithUnsentRecords(db: SupabaseClient, now: Date, limit = 500): Promise<string[]> {
  const certs = await db.from("verifactu_certificates").select("owner_id").gt("not_after", now.toISOString()).limit(5000);
  if (certs.error) throw new Error("verifactu: no se han podido leer los certificados");
  const withCert = new Set((certs.data ?? []).map((r: { owner_id: string }) => r.owner_id));
  if (withCert.size === 0) return [];
  const recs = await db.from("verifactu_records").select("owner_id").in("remission_status", ["pending", "sent"]).not("owner_id", "is", null).order("created_at").limit(10_000);
  if (recs.error) throw new Error("verifactu: no se han podido leer los registros pendientes");
  const out: string[] = [];
  for (const r of (recs.data ?? []) as Array<{ owner_id: string }>) {
    if (withCert.has(r.owner_id) && !out.includes(r.owner_id)) out.push(r.owner_id);
    if (out.length >= limit) break;
  }
  return out;
}

/** ¿Está activada la remisión? Sin VERIFACTU_REMISSION_ENABLED=1 no se envía nada (falla cerrado). */
export const remissionEnabled = (env: NodeJS.ProcessEnv = process.env) => env.VERIFACTU_REMISSION_ENABLED === "1";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Contrato para la pantalla de emisión y el cron: envía los registros pendientes del titular en orden de cadena con su
 * certificado. `userId` debe salir de la sesión del servidor (o del cron), nunca del cliente. Sin remisión activada, sin
 * service_role o sin certificado vigente, no envía nada y devuelve ceros.
 */
export async function submitPendingRecords(userId: string): Promise<RemissionSummary> {
  const zero: RemissionSummary = { sent: 0, accepted: 0, rejected: 0, errors: 0, unconfirmed: 0 };
  if (!remissionEnabled()) return zero;
  const db = createServiceClient();
  if (!db) return zero;
  const key = certKeyFromEnv();
  return submitPendingRecordsWith(
    {
      store: supabaseRemissionStore(db),
      credentials: (id) => loadSigningCredentials(db, id, key, new Date()),
      transport: httpsTransport(),
      environment: aeatEnvironmentFromEnv(),
      now: () => new Date(),
      sleep,
    },
    userId,
  );
}
