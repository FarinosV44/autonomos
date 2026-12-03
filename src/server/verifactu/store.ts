import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppendArgs, AppendFailure, AppendResult, ChainHead, InvoiceForVerifactu, StoredRecord, VerifactuStore } from "./register";

/**
 * Acceso a datos de VERI*FACTU con el cliente de service_role (createServiceClient). Quien lo usa ya ha comprobado la sesión y
 * pasa el titular de la sesión; register.ts vuelve a comprobar que la factura es suya y la base de datos lo comprueba otra vez.
 * Los errores se anotan con su código corto, nunca con datos de la factura ni del titular.
 */

const INVOICE_COLS =
  "id,owner_id,direction,status,series,number,issue_date,counterparty_name,counterparty_tax_id,concept,base_cents,vat_rate,vat_cents,is_rectifying,vf_hash,operation_date,vat_zero_reason";

/** Códigos de error de verifactu_append_record (migración 20261203000100) que el servidor trata. */
function reasonOf(message: string): AppendFailure {
  for (const r of ["chain_conflict", "issuer_taken", "issuer_unverified", "already_registered", "already_voided", "period_filed", "number_not_unique"] as const) {
    if (message.includes(r)) return r;
  }
  if (message.includes("generated_before_previous")) return "clock_behind";
  // Carrera entre dos altas de la misma cadena que pasaron el bloqueo en orden: el índice único salta; se reintenta.
  if (message.includes("verifactu_records_seq_uq") || message.includes("verifactu_records_prev_uidx") || message.includes("verifactu_records_first_uidx")) return "chain_conflict";
  if (message.includes("verifactu_records_invoice_kind_uidx")) return "already_registered";
  return "rejected";
}

const SHORT_CODE = /^[a-z_]{3,40}/;

export function supabaseVerifactuStore(db: SupabaseClient): VerifactuStore {
  return {
    async loadInvoice(invoiceId) {
      const { data, error } = await db.from("invoices").select(INVOICE_COLS).eq("id", invoiceId).maybeSingle<InvoiceForVerifactu>();
      if (error) throw new Error("verifactu: no se ha podido leer la factura");
      return data ?? null;
    },
    async loadIssuer(ownerId) {
      const { data, error } = await db.from("profiles").select("tax_id,full_name").eq("id", ownerId).maybeSingle<{ tax_id: string | null; full_name: string | null }>();
      if (error) throw new Error("verifactu: no se ha podido leer el perfil");
      return data ?? null;
    },
    async chainHead(issuerNif) {
      const { data, error } = await db
        .from("verifactu_chains")
        .select("issuer_nif,owner_id,last_seq,last_hash,last_num_serie,last_fecha_expedicion")
        .eq("issuer_nif", issuerNif)
        .maybeSingle<ChainHead>();
      if (error) throw new Error("verifactu: no se ha podido leer la cadena");
      return data ? { ...data, last_seq: Number(data.last_seq) } : null;
    },
    async findRecord(invoiceId, kind) {
      const { data, error } = await db.from("verifactu_records").select("id,hash,chain_seq,issuer_nif,num_serie,fecha_expedicion").eq("invoice_id", invoiceId).eq("kind", kind).maybeSingle<StoredRecord>();
      if (error) throw new Error("verifactu: no se ha podido leer el registro");
      return data ? { ...data, chain_seq: Number(data.chain_seq) } : null;
    },
    async append(args: AppendArgs): Promise<AppendResult> {
      const { data, error } = await db.rpc("verifactu_append_record", args);
      if (error) {
        const reason = reasonOf(error.message ?? "");
        if (reason === "rejected") console.error("[verifactu] registro rechazado por la base de datos", { code: SHORT_CODE.exec(error.message ?? "")?.[0] ?? "desconocido" });
        return { ok: false, reason };
      }
      const row = (Array.isArray(data) ? data[0] : data) as { record_id: string; chain_seq: number } | undefined;
      if (!row) return { ok: false, reason: "rejected" };
      return { ok: true, recordId: row.record_id, chainSeq: Number(row.chain_seq) };
    },
  };
}

/** Reserva el siguiente número de la serie y año del titular (reserve_invoice_number; atómica). */
export async function reserveInvoiceNumber(db: SupabaseClient, ownerId: string, series: string | null, year: number): Promise<number> {
  const { data, error } = await db.rpc("reserve_invoice_number", { p_owner: ownerId, p_series: series ?? "", p_year: year });
  if (error || typeof data !== "number") throw new Error("verifactu: no se ha podido reservar el número");
  return data;
}
