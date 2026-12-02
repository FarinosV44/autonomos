"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { analyseBankFile, BANK_FIELDS, BANK_LIMITS, type BankField, type BankMapping } from "@/lib/bank";
import { hashMovements } from "@/lib/bank/hash";
import { proposeMatches } from "@/lib/bank/match";
import { decodeCsvBytes } from "@/lib/import/csv-parse";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { createSessionClient } from "@/lib/supabase/server";
import { featureAccess } from "@/server/billing/features";
import { toMatchInvoice, type OpenInvoiceRow } from "@/server/bank/store";
import { limiters } from "@/server/http";
import { requireSessionUser } from "@/server/session";

/**
 * Acciones de /app/conciliacion: leer un extracto (vista previa), guardarlo, confirmar y deshacer emparejamientos y borrar
 * extractos. Todas comprueban sesión, segundo factor y plan (función `conciliacion`), limitan el ritmo por usuario y escriben
 * con el cliente de SESIÓN a través de las funciones SQL de la migración 20261202000500, que vuelven a comprobar titular,
 * segundo factor, importe exacto y los bloqueos de edit_invoice. Nada se aplica sin que la persona lo confirme.
 */

const PREVIEW_ROWS = 10;
const PATH = "/app/conciliacion/";

const fail = (error: string) => ({ ok: false as const, error });

export interface PreviewMovement {
  valueDate: string;
  amountCents: number;
  concept: string;
}

export type StatementPreview =
  | { ok: false; error: string }
  | {
      ok: true;
      source: "norma43" | "csv";
      fileName: string;
      accounts: { label: string | null; from: string; to: string; count: number }[];
      movements: number;
      incomeCents: number;
      outgoingCents: number;
      rows: PreviewMovement[];
      warnings: string[];
      rowErrors: { line: number; message: string }[];
      rowErrorCount: number;
      skipped: number;
      csv?: { headers: string[]; mapping: BankMapping; split: boolean };
    };

export type ImportOutcome = { ok: false; error: string } | { ok: true; inserted: number; duplicates: number; statements: number };

const Overrides = z.partialRecord(z.enum(BANK_FIELDS), z.number().int().min(0).max(60).nullable());

function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const base = name.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim().slice(0, 120) || "extracto";
}

async function prepare(form: FormData) {
  const supabase = await createSessionClient();
  const state = supabase ? await sessionMfaState(supabase) : null;
  if (!supabase || !state) return fail("Tu sesión ha caducado. Vuelve a iniciar sesión.");
  if (state.blocked) return fail("Verifica tu segundo factor para usar la conciliación.");
  const userId = state.user.id;
  if (!(await featureAccess(supabase, userId, "conciliacion")).allowed) return fail("La conciliación bancaria no está incluida en tu plan.");
  if (!limiters.api.check(`bank:${userId}`).ok) return fail("Demasiados intentos seguidos; espera un minuto.");

  let overrides: Partial<Record<BankField, number | null>> = {};
  const raw = form.get("overrides");
  if (typeof raw === "string" && raw !== "") {
    if (raw.length > 2000) return fail("El mapeo de columnas no es válido.");
    try {
      const parsed = Overrides.safeParse(JSON.parse(raw));
      if (!parsed.success) return fail("El mapeo de columnas no es válido.");
      overrides = parsed.data;
    } catch {
      return fail("El mapeo de columnas no es válido.");
    }
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Elige el archivo del extracto (Norma 43 o CSV).");
  // El tamaño se comprueba ANTES de leer el contenido.
  if (file.size > BANK_LIMITS.maxBytes) return fail(`El archivo pesa más de ${Math.round(BANK_LIMITS.maxBytes / 1000)} KB. Descarga el extracto por periodos más cortos.`);
  const analysis = analyseBankFile(decodeCsvBytes(await file.arrayBuffer()), overrides);
  if (!analysis.ok) return fail(analysis.error);
  return { ok: true as const, supabase, userId, analysis, fileName: safeFileName(file.name) };
}

/** Paso 1: lee el archivo y enseña qué ha entendido (formato, columnas, primeros movimientos). No guarda nada. */
export async function previewStatement(form: FormData): Promise<StatementPreview> {
  const p = await prepare(form);
  if (!p.ok) return fail(p.error);
  const { analysis } = p;
  const all = analysis.accounts.flatMap((a) => a.movements);
  return {
    ok: true,
    source: analysis.source,
    fileName: p.fileName,
    accounts: analysis.accounts.map((a) => ({ label: a.label, from: a.periodFrom, to: a.periodTo, count: a.movements.length })),
    movements: all.length,
    incomeCents: all.filter((m) => m.amountCents > 0).reduce((s, m) => s + m.amountCents, 0),
    outgoingCents: all.filter((m) => m.amountCents < 0).reduce((s, m) => s - m.amountCents, 0),
    rows: all.slice(0, PREVIEW_ROWS).map((m) => ({ valueDate: m.valueDate, amountCents: m.amountCents, concept: m.concept })),
    warnings: analysis.warnings,
    rowErrors: (analysis.csv?.rowErrors ?? []).slice(0, PREVIEW_ROWS),
    rowErrorCount: analysis.csv?.rowErrors.length ?? 0,
    skipped: analysis.csv?.skipped ?? 0,
    csv: analysis.csv ? { headers: analysis.csv.headers, mapping: analysis.csv.mapping, split: analysis.csv.split } : undefined,
  };
}

function importErrorText(message: string): string {
  if (message.includes("mfa_required")) return "Necesitas verificar tu segundo factor.";
  if (message.includes("too_many_movements")) return "Has llegado al máximo de movimientos guardados (50.000). Borra extractos antiguos y vuelve a intentarlo.";
  if (message.includes("too_many_statements")) return "Has llegado al máximo de extractos guardados (500). Borra extractos antiguos y vuelve a intentarlo.";
  return "No se ha podido guardar el extracto. Inténtalo de nuevo: los movimientos repetidos se detectan solos.";
}

/** Paso 2: vuelve a leer el archivo en servidor (nunca confía en la vista previa) y guarda los movimientos nuevos. */
export async function importStatement(form: FormData): Promise<ImportOutcome> {
  const p = await prepare(form);
  if (!p.ok) return fail(p.error);
  const { supabase, analysis } = p;
  let inserted = 0;
  let duplicates = 0;
  let statements = 0;
  for (const account of analysis.accounts) {
    const hashes = hashMovements(account.movements, account.key);
    const payload = account.movements.map((m, i) => ({
      booking_date: m.bookingDate,
      value_date: m.valueDate,
      amount_cents: m.amountCents,
      concept: m.concept,
      reference: m.reference,
      hash: hashes[i],
    }));
    const { data, error } = await supabase.rpc("import_bank_statement", {
      p_source: analysis.source,
      p_file_name: p.fileName,
      p_account_label: account.label,
      p_period_from: account.periodFrom,
      p_period_to: account.periodTo,
      p_movements: payload,
    });
    if (error) return fail(importErrorText(error.message ?? ""));
    const r = data as { statement_id: string | null; inserted: number; duplicates: number } | null;
    inserted += r?.inserted ?? 0;
    duplicates += r?.duplicates ?? 0;
    if (r?.statement_id) statements += 1;
  }
  revalidatePath(PATH);
  return { ok: true, inserted, duplicates, statements };
}

const requireAccess = async () => {
  const s = await requireSessionUser(PATH);
  if (!(await featureAccess(s.supabase, s.user.id, "conciliacion")).allowed) redirect(`${PATH}?aviso=plan`);
  return s;
};

function back(code: string, extra: Record<string, string | number> = {}): never {
  const p = new URLSearchParams({ aviso: code, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])) });
  redirect(`${PATH}?${p.toString()}`);
}

function revalidateAll() {
  for (const path of [PATH, "/app/", "/app/facturas/", "/app/impuestos/", "/app/libros/"]) revalidatePath(path);
}

const Pair = z.string().max(80).transform((s) => s.split(":")).pipe(z.tuple([z.uuid(), z.uuid()]));
const BULK_MAX = 200;

/**
 * Confirma emparejamientos: uno (botón «Confirmar» de una fila, campo `only`) o varios (casillas `pair`). La puntuación que se
 * guarda la recalcula el servidor; la base de datos comprueba que el importe sea exacto y aplica los bloqueos de las facturas.
 */
export async function confirmMatches(form: FormData): Promise<void> {
  const { supabase, user } = await requireAccess();
  if (!limiters.api.check(`bank-confirm:${user.id}`).ok) back("ritmo");
  const only = form.get("only");
  const raw = typeof only === "string" && only !== "" ? [only] : form.getAll("pair").filter((v): v is string => typeof v === "string");
  if (raw.length === 0) back("nada_seleccionado");
  if (raw.length > BULK_MAX) back("demasiadas");
  const pairs: [string, string][] = [];
  for (const r of raw) {
    const p = Pair.safeParse(r);
    if (!p.success) back("error");
    pairs.push(p.data);
  }
  if (new Set(pairs.map(([m]) => m)).size !== pairs.length) back("error");

  const movIds = pairs.map(([m]) => m);
  const invIds = [...new Set(pairs.map(([, i]) => i))];
  const [movs, invs] = await Promise.all([
    supabase.from("bank_movements").select("id,value_date,amount_cents,concept,reference").eq("owner_id", user.id).in("id", movIds),
    supabase.from("invoices").select("id,direction,series,number,issue_date,due_date,counterparty_name,counterparty_tax_id,total_cents").eq("owner_id", user.id).in("id", invIds).returns<OpenInvoiceRow[]>(),
  ]);
  if (movs.error || invs.error) back("error");
  const movById = new Map((movs.data ?? []).map((m) => [m.id as string, m]));
  const invById = new Map((invs.data ?? []).map((i) => [i.id, toMatchInvoice(i)]));
  const items = pairs.map(([movement_id, invoice_id]) => {
    const m = movById.get(movement_id);
    const inv = invById.get(invoice_id);
    const score = m && inv ? (proposeMatches([{ id: movement_id, valueDate: m.value_date, amountCents: Number(m.amount_cents), concept: m.concept ?? "", reference: m.reference }], [inv])[0]?.score ?? 0) : 0;
    return { movement_id, invoice_id, score };
  });

  const { data, error } = await supabase.rpc("confirm_bank_matches", { p_items: items });
  if (error) back(error.message?.includes("mfa_required") ? "mfa" : "error");
  const results = (data ?? []) as { ok: boolean; error?: string }[];
  const okCount = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  revalidateAll();
  back(okCount > 0 ? "confirmadas" : "no_confirmadas", { n: okCount, fallos: failed.length, ...(failed[0]?.error ? { motivo: failed[0].error } : {}) });
}

/** Deshace un emparejamiento: la factura vuelve a su estado de cobro anterior y el movimiento a «sin casar». */
export async function undoMatch(form: FormData): Promise<void> {
  const { supabase, user } = await requireAccess();
  if (!limiters.api.check(`bank-undo:${user.id}`).ok) back("ritmo");
  const id = z.uuid().safeParse(form.get("movement"));
  if (!id.success) back("error");
  const { data, error } = await supabase.rpc("undo_bank_match", { p_movement_id: id.data });
  if (error) {
    const m = error.message ?? "";
    back(m.includes("period_filed") ? "deshacer_bloqueado" : m.includes("mfa_required") ? "mfa" : "error");
  }
  revalidateAll();
  back((data as { restored?: boolean } | null)?.restored === false ? "deshecho_sin_factura" : "deshecho");
}

/** Borra un extracto y sus movimientos. La base de datos lo impide si alguno está casado (primero hay que deshacerlo). */
export async function deleteStatement(form: FormData): Promise<void> {
  const { supabase, user } = await requireAccess();
  const id = z.uuid().safeParse(form.get("statement"));
  if (!id.success || form.get("confirmar") !== "on") back("borrar_sin_confirmar");
  const { data, error } = await supabase.from("bank_statements").delete().eq("id", id.data).eq("owner_id", user.id).select("id");
  if (error) back("error");
  revalidateAll();
  back((data ?? []).length > 0 ? "extracto_borrado" : "extracto_bloqueado");
}
