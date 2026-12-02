import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MatchInvoice } from "@/lib/bank/match";

/**
 * Acceso a datos de la conciliación. SIEMPRE con el cliente de SESIÓN (RLS y segundo factor) y con filtro por owner_id: la
 * política de lectura de facturas también deja ver las de los clientes a un profesional asignado y el filtro evita mezclarlas.
 */

const PAGE = 500;
/** Facturas pendientes que se cargan para emparejar (de cualquier ejercicio). */
export const MAX_OPEN_INVOICES = 5_000;
/** Movimientos sin casar que se muestran y empareja cada vez. */
export const MAX_PENDING_MOVEMENTS = 600;

export interface MovementRow {
  id: string;
  statement_id: string;
  booking_date: string;
  value_date: string;
  amount_cents: number;
  concept: string;
  reference: string;
}

export interface MatchedRow extends MovementRow {
  matched_invoice_id: string | null;
  matched_at: string;
}

export interface StatementRow {
  id: string;
  source: "norma43" | "csv";
  file_name: string | null;
  account_label: string | null;
  period_from: string | null;
  period_to: string | null;
  movements_count: number;
  created_at: string;
}

export interface OpenInvoiceRow {
  id: string;
  direction: "issued" | "received";
  series: string | null;
  number: string | null;
  issue_date: string;
  due_date: string | null;
  counterparty_name: string | null;
  counterparty_tax_id: string | null;
  total_cents: number | string;
}

const INVOICE_COLS = "id,direction,series,number,issue_date,due_date,counterparty_name,counterparty_tax_id,total_cents";
const MOVEMENT_COLS = "id,statement_id,booking_date,value_date,amount_cents,concept,reference";

const toNumber = (v: number | string) => Number(v);

export function toMatchInvoice(r: OpenInvoiceRow): MatchInvoice {
  return {
    id: r.id,
    direction: r.direction,
    series: r.series,
    number: r.number,
    issueDate: r.issue_date,
    dueDate: r.due_date,
    counterpartyName: r.counterparty_name,
    counterpartyTaxId: r.counterparty_tax_id,
    totalCents: toNumber(r.total_cents),
  };
}

/** Facturas confirmadas con cobro o pago pendiente. `unknown` no entra: se trata como ya pagada (igual que en los pendientes del resumen). */
export async function loadOpenInvoices(supabase: SupabaseClient, userId: string): Promise<OpenInvoiceRow[]> {
  const out: OpenInvoiceRow[] = [];
  for (let from = 0; from < MAX_OPEN_INVOICES; from += PAGE) {
    const { data, error } = await supabase
      .from("invoices")
      .select(INVOICE_COLS)
      .eq("owner_id", userId)
      .eq("status", "confirmed")
      .eq("payment_status", "pending")
      .order("issue_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
      .returns<OpenInvoiceRow[]>();
    if (error) throw new Error("No se han podido cargar las facturas pendientes");
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

export async function loadPendingMovements(supabase: SupabaseClient, userId: string): Promise<{ rows: MovementRow[]; total: number }> {
  const { data, error, count } = await supabase
    .from("bank_movements")
    .select(MOVEMENT_COLS, { count: "exact" })
    .eq("owner_id", userId)
    .eq("status", "pending")
    .order("value_date", { ascending: true })
    .order("id", { ascending: true })
    .limit(MAX_PENDING_MOVEMENTS)
    .returns<MovementRow[]>();
  if (error) throw new Error("No se han podido cargar los movimientos");
  return { rows: data ?? [], total: count ?? (data ?? []).length };
}

export async function loadMatched(supabase: SupabaseClient, userId: string, limit = 30): Promise<{ rows: MatchedRow[]; invoices: Map<string, OpenInvoiceRow> }> {
  const { data, error } = await supabase
    .from("bank_movements")
    .select(`${MOVEMENT_COLS},matched_invoice_id,matched_at`)
    .eq("owner_id", userId)
    .eq("status", "matched")
    .order("matched_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(limit)
    .returns<MatchedRow[]>();
  if (error) throw new Error("No se han podido cargar los emparejamientos");
  const rows = data ?? [];
  const ids = [...new Set(rows.map((r) => r.matched_invoice_id).filter((v): v is string => Boolean(v)))];
  const invoices = new Map<string, OpenInvoiceRow>();
  if (ids.length > 0) {
    const inv = await supabase.from("invoices").select(INVOICE_COLS).eq("owner_id", userId).in("id", ids).returns<OpenInvoiceRow[]>();
    if (inv.error) throw new Error("No se han podido cargar las facturas casadas");
    for (const r of inv.data ?? []) invoices.set(r.id, r);
  }
  return { rows, invoices };
}

export async function loadStatements(supabase: SupabaseClient, userId: string, limit = 20): Promise<{ rows: StatementRow[]; lockedIds: Set<string> }> {
  const { data, error } = await supabase
    .from("bank_statements")
    .select("id,source,file_name,account_label,period_from,period_to,movements_count,created_at")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(limit)
    .returns<StatementRow[]>();
  if (error) throw new Error("No se han podido cargar los extractos");
  const rows = data ?? [];
  const lockedIds = new Set<string>();
  if (rows.length > 0) {
    const m = await supabase.from("bank_movements").select("statement_id").eq("owner_id", userId).eq("status", "matched").in("statement_id", rows.map((r) => r.id)).returns<{ statement_id: string }[]>();
    if (m.error) throw new Error("No se han podido cargar los extractos");
    for (const r of m.data ?? []) lockedIds.add(r.statement_id);
  }
  return { rows, lockedIds };
}
