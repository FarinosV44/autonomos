"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { analyseImport, dateRange, IMPORT_LIMITS, importCounts, markDuplicates, type ImportRowResult } from "@/lib/import";
import { decodeCsvBytes } from "@/lib/import/csv-parse";
import { IMPORT_FIELDS, type ImportField, type ImportMapping } from "@/lib/import/presets";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { limiters } from "@/server/http";
import { featureAccess } from "@/server/billing/features";
import { countInvoices, insertInvoices, loadExistingKeys, MAX_ACCOUNT_INVOICES } from "@/server/import";

/** Filas que se devuelven a la pantalla (el resto solo cuenta en los totales). */
const PREVIEW_ROWS = 300;

export interface PreviewRow {
  line: number;
  status: ImportRowResult["status"];
  errors: string[];
  warnings: string[];
  preview: ImportRowResult["preview"];
  duplicateOf?: string;
}

export type PreviewResult =
  | { ok: false; error: string }
  | {
      ok: true;
      headers: string[];
      mapping: ImportMapping;
      direction: "issued" | "received";
      presetNote: string;
      verified: boolean;
      counts: ReturnType<typeof importCounts>;
      rows: PreviewRow[];
      truncated: boolean;
    };

export type CommitResult = { ok: false; error: string } | { ok: true; inserted: number; duplicates: number; skippedErrors: number };

const Overrides = z.record(z.enum(IMPORT_FIELDS), z.number().int().min(0).max(IMPORT_LIMITS.maxColumns).nullable());
const Options = z.object({
  preset: z.string().max(20),
  direction: z.enum(["auto", "issued", "received"]),
  overrides: z.string().max(2000).optional(),
});

const fail = (error: string) => ({ ok: false as const, error });

async function prepare(form: FormData) {
  const supabase = await createSessionClient();
  const state = supabase ? await sessionMfaState(supabase) : null;
  if (!supabase || !state) return fail("Tu sesión ha caducado. Vuelve a iniciar sesión.");
  if (state.blocked) return fail("Verifica tu segundo factor para importar.");
  const data = { user: state.user };
  const userId = data.user.id;
  // Con el cobro activo, el importador es del plan Digital (con los cobros cerrados está abierto).
  if (!(await featureAccess(supabase, userId, "importador")).allowed) return fail("El importador no está incluido en tu plan.");
  // Cada análisis relee todo el archivo y consulta la base de datos: se limita por usuario.
  if (!limiters.api.check(`import:${userId}`).ok) return fail("Demasiados intentos seguidos; espera un minuto.");

  const options = Options.safeParse({ preset: form.get("preset"), direction: form.get("direction"), overrides: form.get("overrides") ?? undefined });
  if (!options.success) return fail("Los datos del formulario no son válidos.");
  let overrides: Partial<Record<ImportField, number | null>> = {};
  if (options.data.overrides) {
    try {
      const parsed = Overrides.safeParse(JSON.parse(options.data.overrides));
      if (!parsed.success) return fail("El mapeo de columnas no es válido.");
      overrides = parsed.data;
    } catch {
      return fail("El mapeo de columnas no es válido.");
    }
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Elige un archivo CSV.");
  // El tamaño se comprueba ANTES de leer el contenido.
  if (file.size > IMPORT_LIMITS.maxBytes) return fail(`El archivo pesa más de ${Math.round(IMPORT_LIMITS.maxBytes / 1000)} KB. Divídelo en partes más pequeñas.`);
  const text = decodeCsvBytes(await file.arrayBuffer());

  const analysis = analyseImport({ text, preset: options.data.preset, direction: options.data.direction, overrides });
  if (!analysis.ok) return fail(analysis.error);
  const range = dateRange(analysis.results);
  if (range) {
    try {
      markDuplicates(analysis.results, await loadExistingKeys(supabase, userId, range));
    } catch (e) {
      return fail(e instanceof Error ? e.message : "No se han podido comprobar los duplicados.");
    }
  }
  return { ok: true as const, supabase, userId, analysis };
}

/** Paso 1 y 2: lee el archivo, propone el mapeo y devuelve la vista previa con errores por fila y duplicados. No guarda nada. */
export async function previewImport(form: FormData): Promise<PreviewResult> {
  const p = await prepare(form);
  if (!p.ok) return { ok: false, error: p.error };
  const { analysis } = p;
  return {
    ok: true,
    headers: analysis.headers,
    mapping: analysis.mapping,
    direction: analysis.direction,
    presetNote: analysis.presetNote,
    verified: analysis.verified,
    counts: importCounts(analysis.results),
    rows: analysis.results.slice(0, PREVIEW_ROWS).map(({ line, status, errors, warnings, preview, duplicateOf }) => ({ line, status, errors, warnings, preview, duplicateOf })),
    truncated: analysis.results.length > PREVIEW_ROWS,
  };
}

/** Paso 3: vuelve a leer y validar el archivo en servidor (nunca confía en lo que mostró la vista previa) e inserta las filas válidas. */
export async function commitImport(form: FormData): Promise<CommitResult> {
  const p = await prepare(form);
  if (!p.ok) return { ok: false, error: p.error };
  const { supabase, userId, analysis } = p;
  const valid = analysis.results.filter((r) => r.status === "ok" && r.invoice).map((r) => r.invoice!);
  if (valid.length === 0) return { ok: false, error: "No hay ninguna factura válida que importar." };
  try {
    if ((await countInvoices(supabase, userId)) + valid.length > MAX_ACCOUNT_INVOICES) {
      return { ok: false, error: `Con estas facturas superarías el máximo de ${MAX_ACCOUNT_INVOICES.toLocaleString("es-ES")} por cuenta. Contacta con soporte.` };
    }
    const out = await insertInvoices(supabase, userId, valid);
    for (const path of ["/app/", "/app/facturas/", "/app/libros/", "/app/impuestos/", "/app/informes/"]) revalidatePath(path);
    const counts = importCounts(analysis.results);
    return { ok: true, inserted: out.inserted, duplicates: counts.duplicates + out.duplicates, skippedErrors: counts.errors };
  } catch {
    return { ok: false, error: "No se han podido guardar las facturas. Comprueba en «Ingresos y gastos» lo que ya se ha importado y vuelve a intentarlo: las repetidas se detectan solas." };
  }
}
