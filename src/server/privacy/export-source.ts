import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { EXPORT_PAGE_SIZE, EXPORT_ROW_LIMIT } from "./export-spec";
import type { ExportSource, Row } from "./export";

/** Valores por consulta `in (...)`: acota la longitud de la URL de la API REST. */
const IN_CHUNK = 100;
const DOCUMENTS_BUCKET = "documents";
/** Tope de un archivo del bucket (el del bucket es 20 MB). */
const MAX_FILE_BYTES = 21 * 1024 * 1024;

/**
 * Fuente de la exportación con el CLIENTE DE SESIÓN del titular (nunca service_role): RLS, el segundo factor y las políticas del
 * bucket siguen aplicándose. Los errores se relanzan con un código corto (sin el texto de Supabase, que podría llevar datos).
 */
export function sessionExportSource(supabase: SupabaseClient): ExportSource {
  return {
    async select(table, columns, filter, order) {
      const rows: Row[] = [];
      let truncated = false;
      for (let i = 0; i < filter.values.length && !truncated; i += IN_CHUNK) {
        const chunk = filter.values.slice(i, i + IN_CHUNK);
        for (let from = 0; ; from += EXPORT_PAGE_SIZE) {
          let q = supabase.from(table).select(columns);
          q = chunk.length === 1 ? q.eq(filter.column, chunk[0]) : q.in(filter.column, chunk);
          for (const col of order.split(",")) q = q.order(col.trim(), { ascending: true });
          const { data, error } = await q.range(from, from + EXPORT_PAGE_SIZE - 1);
          if (error) throw new Error("export:" + table);
          const page = (data ?? []) as unknown as Row[];
          rows.push(...page);
          if (rows.length > EXPORT_ROW_LIMIT) {
            truncated = true;
            break;
          }
          if (page.length < EXPORT_PAGE_SIZE) break;
        }
      }
      return { rows, truncated };
    },
    async download(path) {
      const { data, error } = await supabase.storage.from(DOCUMENTS_BUCKET).download(path);
      if (error || !data || data.size > MAX_FILE_BYTES) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
  };
}
