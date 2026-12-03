import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { vatMentionFromXml, type InvoicePdfData } from "@/lib/invoice-pdf";
import { centsToAmount, isoDateToAeat, qrUrlFromParams } from "@/lib/verifactu";
import { aeatEnvironmentFromEnv } from "./config";

/**
 * Lectura de los registros VERI*FACTU de una factura para la ficha y el PDF, con el cliente de SESIÓN: la RLS de verifactu_records
 * (titular y segundo factor, política restrictiva mfa_required) decide qué se ve, y además se filtra por titular.
 */

export interface RemissionView {
  status: string;
  error: string | null;
  /** CSV de la AEAT, si la remisión lo guarda (columna de la unidad de remisión; aún no existe en esta rama). */
  csv: string | null;
  updatedAt: string | null;
}

export interface VerifactuInvoiceView {
  numSerie: string;
  fechaExpedicion: string;
  hash: string;
  chainSeq: number;
  alta: RemissionView;
  anulacion: RemissionView | null;
}

type RecordRow = Record<string, unknown> & {
  kind: "alta" | "anulacion";
  num_serie: string;
  fecha_expedicion: string;
  hash: string;
  chain_seq: number;
  issuer_nif: string;
  importe_total_cents: number | null;
  xml: string;
  remission_status: string;
  remission_error: string | null;
  remission_updated_at: string | null;
};

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function remissionOf(r: RecordRow): RemissionView {
  return { status: r.remission_status, error: str(r.remission_error), csv: str(r.remission_csv) ?? str(r.csv), updatedAt: str(r.remission_updated_at) };
}

async function loadRecords(supabase: SupabaseClient, ownerId: string, invoiceId: string): Promise<RecordRow[]> {
  // «*»: la columna del CSV la añade la unidad de remisión; así la ficha la muestra en cuanto exista, sin romper antes.
  const { data, error } = await supabase.from("verifactu_records").select("*").eq("invoice_id", invoiceId).eq("owner_id", ownerId).limit(2);
  if (error) return [];
  return (data ?? []) as RecordRow[];
}

/** Estado VERI*FACTU de una factura; null si no tiene registro de alta. */
export async function loadVerifactuView(supabase: SupabaseClient, ownerId: string, invoiceId: string): Promise<VerifactuInvoiceView | null> {
  const rows = await loadRecords(supabase, ownerId, invoiceId);
  const alta = rows.find((r) => r.kind === "alta");
  if (!alta) return null;
  const anul = rows.find((r) => r.kind === "anulacion");
  return { numSerie: alta.num_serie, fechaExpedicion: alta.fecha_expedicion, hash: alta.hash, chainSeq: Number(alta.chain_seq), alta: remissionOf(alta), anulacion: anul ? remissionOf(anul) : null };
}

const XML_ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
const xmlText = (xml: string, tag: string) => {
  const raw = new RegExp(`${tag}>([^<]*)<`).exec(xml)?.[1];
  return raw === undefined ? null : raw.replace(/&(amp|lt|gt|quot|apos);/g, (m) => XML_ENTITIES[m]);
};

interface InvoiceForPdf {
  id: string;
  direction: string;
  status: string;
  counterparty_name: string | null;
  counterparty_tax_id: string | null;
  concept: string | null;
  base_cents: number;
  vat_rate: number;
  vat_cents: number;
  withholding_rate: number | null;
  withholding_cents: number;
  total_cents: number;
  issuer_address: string | null;
  counterparty_address: string | null;
  operation_date: string | null;
  quantity: number | string | null;
  unit_price_cents: number | null;
}

/**
 * Datos del PDF de una factura registrada. Emisor, número, fecha e importe del QR salen del REGISTRO DE ALTA (lo que se envió a la
 * AEAT), no del perfil actual. null si la factura no es del titular, no es emitida o no tiene alta.
 */
export async function loadInvoicePdfData(supabase: SupabaseClient, ownerId: string, invoiceId: string, now: Date): Promise<InvoicePdfData | null> {
  const { data: inv } = await supabase
    .from("invoices")
    .select("id,direction,status,counterparty_name,counterparty_tax_id,concept,base_cents,vat_rate,vat_cents,withholding_rate,withholding_cents,total_cents,issuer_address,counterparty_address,operation_date,quantity,unit_price_cents")
    .eq("id", invoiceId)
    .eq("owner_id", ownerId)
    .maybeSingle<InvoiceForPdf>();
  if (!inv || inv.direction !== "issued") return null;
  const rows = await loadRecords(supabase, ownerId, invoiceId);
  const alta = rows.find((r) => r.kind === "alta");
  if (!alta || alta.importe_total_cents === null) return null;
  const environment = aeatEnvironmentFromEnv();
  // Destinatario, domicilios (el del emisor, copiado al emitir), descripción, cantidad, precio e importes, de la factura: una
  // emitida y confirmada no cambia esos campos (invoices_guard).
  return {
    numSerie: alta.num_serie,
    issueDate: alta.fecha_expedicion,
    operationDate: inv.operation_date,
    issuer: { name: xmlText(alta.xml, "NombreRazonEmisor") ?? "", nif: alta.issuer_nif, address: inv.issuer_address },
    recipient: { name: inv.counterparty_name ?? "", nif: inv.counterparty_tax_id ?? "", address: inv.counterparty_address },
    description: inv.concept ?? "",
    quantity: inv.quantity === null ? null : Number(inv.quantity),
    unitPriceCents: inv.unit_price_cents === null ? null : Number(inv.unit_price_cents),
    baseCents: Number(inv.base_cents),
    vatRate: Number(inv.vat_rate),
    vatCents: Number(inv.vat_cents),
    withholdingRate: Number(inv.withholding_rate ?? 0),
    withholdingCents: Number(inv.withholding_cents),
    importeTotalCents: Number(alta.importe_total_cents),
    totalDueCents: Number(inv.total_cents),
    vatMention: vatMentionFromXml(alta.xml),
    qrUrl: qrUrlFromParams(
      { nif: alta.issuer_nif, numserie: alta.num_serie, fecha: isoDateToAeat(alta.fecha_expedicion), importe: centsToAmount(Number(alta.importe_total_cents)) },
      environment,
      true,
    ),
    environment,
    voided: inv.status === "void" || rows.some((r) => r.kind === "anulacion"),
    createdAt: now,
  };
}
