import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { invoiceKey } from "@/lib/import";
import { buildInvoiceRow, type ValidatedInvoice } from "@/lib/invoice-row";

/**
 * Acceso a datos del importador. Siempre con el cliente de SESIÓN (RLS) y filtro por owner_id: la política de
 * lectura de facturas también deja ver las de los clientes a un profesional asignado, y el filtro evita mezclarlas.
 */

const PAGE = 500;
/** Tope de facturas de un usuario que el panel carga (ver loadAllInvoices): importar no puede superarlo. */
export const MAX_ACCOUNT_INVOICES = 20_000;
const MAX_EXISTING_SCAN = 60_000;

interface ExistingRow {
  direction: string;
  number: string | null;
  issue_date: string;
  counterparty_tax_id: string | null;
  counterparty_name: string | null;
  base_cents: number | string;
  vat_rate: number | string;
}

/** Claves de duplicado de las facturas ya registradas en el rango de fechas del archivo. */
export async function loadExistingKeys(supabase: SupabaseClient, userId: string, range: { min: string; max: string }): Promise<Set<string>> {
  const keys = new Set<string>();
  for (let from = 0; from < MAX_EXISTING_SCAN; from += PAGE) {
    const { data, error } = await supabase
      .from("invoices")
      .select("direction,number,issue_date,counterparty_tax_id,counterparty_name,base_cents,vat_rate")
      .eq("owner_id", userId)
      .neq("status", "void")
      .gte("issue_date", range.min)
      .lte("issue_date", range.max)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
      .returns<ExistingRow[]>();
    if (error) throw new Error("No se han podido comprobar los duplicados");
    for (const r of data ?? []) keys.add(invoiceKey({ ...r, base_cents: Number(r.base_cents), vat_rate: Number(r.vat_rate) }));
    if ((data ?? []).length < PAGE) return keys;
  }
  throw new Error("Hay demasiadas facturas en ese periodo para comprobar los duplicados");
}

export async function countInvoices(supabase: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await supabase.from("invoices").select("id", { count: "exact", head: true }).eq("owner_id", userId);
  if (error || count === null) throw new Error("No se han podido contar las facturas");
  return count;
}

export interface InsertOutcome {
  inserted: number;
  /**
   * Rechazadas con 23505 por la base de datos: el índice de duplicados (alguien las registró entre la vista previa y la
   * importación) o un número que ya está en una factura registrada en VERI*FACTU de esa serie y año (aunque esté anulada).
   */
  duplicates: number;
}

/** Inserta por lotes con la misma construcción de fila que el alta manual. Ante un duplicado repite el lote fila a fila. */
export async function insertInvoices(supabase: SupabaseClient, userId: string, invoices: readonly ValidatedInvoice[]): Promise<InsertOutcome> {
  const out: InsertOutcome = { inserted: 0, duplicates: 0 };
  const CHUNK = 100;
  for (let i = 0; i < invoices.length; i += CHUNK) {
    const rows = invoices.slice(i, i + CHUNK).map((v) => buildInvoiceRow(userId, v));
    const { error } = await supabase.from("invoices").insert(rows);
    if (!error) {
      out.inserted += rows.length;
      continue;
    }
    if (error.code !== "23505") throw new Error("No se ha podido guardar el lote de facturas");
    for (const row of rows) {
      const one = await supabase.from("invoices").insert(row);
      if (!one.error) out.inserted += 1;
      else if (one.error.code === "23505") out.duplicates += 1;
      else throw new Error("No se ha podido guardar una factura");
    }
  }
  return out;
}
