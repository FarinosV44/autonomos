/**
 * Migración 20261201001300 (lectura de documentos con IA), sobre PGlite con TODAS las migraciones reales: el usuario
 * no puede escribir el estado ni el resultado de un documento, nadie ve lo de otro, un duplicado no puede apuntar a un
 * documento ajeno, reclamar un documento es atómico e idempotente, el cupo de lecturas es atómico (mes y prueba
 * gratuita), las reglas son del titular con segundo factor, y el consumo solo lo lee administración.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const M = "cccccccc-cccc-cccc-cccc-cccccccccccc"; // con segundo factor verificado
let db: PGlite;
let docA: string;
let docB: string;

async function as<T>(userId: string | null, sql: string, params: unknown[] = [], aal = "aal1"): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query("set local role " + (userId ? "authenticated" : "anon"));
    return (await tx.query<T>(sql, params)).rows;
  });
}
async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    await tx.query("set local role service_role");
    return (await tx.query<T>(sql, params)).rows;
  });
}
const fails = (p: Promise<unknown>) => expect(p).rejects.toThrow();
const newDoc = async (owner: string, n: number) =>
  (
    await as<{ id: string }>(owner, "insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'ticket.jpg', 'image/jpeg', 1000, $3) returning id", [owner, owner + "/doc-" + n + ".jpg", "sha-" + owner + "-" + n])
  )[0].id;

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, M]) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, id + "@example.test"]);
  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [M]);
  docA = await newDoc(A, 1);
  docB = await newDoc(B, 1);
}, 60_000);

describe("documentos", () => {
  it("el titular da de alta el documento; no puede escribir estado, resultado ni cupo contado", async () => {
    expect((await as<{ status: string }>(A, "select status from public.documents where id = $1", [docA]))[0].status).toBe("uploaded");
    await fails(as(A, "update public.documents set status = 'confirmed' where id = $1", [docA]));
    await fails(as(A, "update public.documents set extraction = '{}'::jsonb where id = $1", [docA]));
    await fails(as(A, "update public.documents set quota_counted_at = now() where id = $1", [docA]));
    await fails(as(A, "insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256, status) values ($1, $2, 'x', 'image/jpeg', 1, 'z', 'validated')", [A, A + "/z.jpg"]));
  });

  it("nadie ve ni toca los documentos de otro; la ruta debe colgar de su carpeta", async () => {
    expect(await as(B, "select id from public.documents where id = $1", [docA])).toEqual([]);
    await as(B, "update public.documents set original_name = 'robado' where id = $1", [docA]);
    expect((await asService<{ original_name: string }>("select original_name from public.documents where id = $1", [docA]))[0].original_name).toBe("ticket.jpg");
    await fails(as(A, "insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x', 'image/jpeg', 1, 'y')", [A, B + "/x.jpg"]));
    await fails(as(A, "insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x', 'image/jpeg', 1, 'y')", [B, B + "/x.jpg"]));
  });

  it("el mismo archivo (sha256) no se sube dos veces", async () => {
    await fails(as(A, "insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x', 'image/jpeg', 1, $3)", [A, A + "/otro.jpg", "sha-" + A + "-1"]));
  });

  it("los nuevos estados de la bandeja se admiten; uno inventado no", async () => {
    for (const s of ["validated", "duplicate", "archived", "needs_review", "confirmed"]) await asService("update public.documents set status = $1 where id = $2", [s, docB]);
    await fails(asService("update public.documents set status = 'borrado' where id = $1", [docB]));
    await asService("update public.documents set status = 'uploaded' where id = $1", [docB]);
  });

  it("un duplicado no puede apuntar a un documento de otro titular", async () => {
    const second = await newDoc(A, 2);
    await asService("update public.documents set duplicate_of = $1 where id = $2", [docA, second]);
    await fails(asService("update public.documents set duplicate_of = $1 where id = $2", [docB, second]));
  });

  it("con segundo factor verificado hace falta sesión aal2", async () => {
    await fails(newDoc(M, 1));
    const ok = await as<{ id: string }>(M, "insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x', 'image/jpeg', 1, 'm1') returning id", [M, M + "/m1.jpg"], "aal2");
    expect(ok).toHaveLength(1);
  });
});

describe("reclamar un documento para leerlo (transición atómica)", () => {
  const claim = (doc: string, owner: string) => asService<{ doc_id: string; doc_attempts: number }>("select * from public.document_claim($1, $2, 300, 5)", [doc, owner]);

  it("solo service_role; el titular de la petición debe ser el del documento", async () => {
    await fails(as(A, "select * from public.document_claim($1, $2, 300, 5)", [docA, A]));
    expect(await claim(docA, B)).toEqual([]);
  });

  it("idempotente: la segunda llamada no lo reclama; atascado más de N segundos se puede volver a reclamar", async () => {
    const first = await claim(docA, A);
    expect(first).toEqual([expect.objectContaining({ doc_id: docA, doc_attempts: 1 })]);
    expect(await claim(docA, A)).toEqual([]);
    await asService("update public.documents set processing_started_at = now() - interval '10 minutes' where id = $1", [docA]);
    expect(await claim(docA, A)).toEqual([expect.objectContaining({ doc_attempts: 2 })]);
  });

  it("devolver a pendiente no gasta intento; agotados los intentos ya no se reclama", async () => {
    expect((await asService<{ r: boolean }>("select public.document_requeue($1, $2, 'quota_exceeded') as r", [docA, A]))[0].r).toBe(true);
    const [row] = await asService<{ status: string; attempts: number; last_error: string }>("select status, attempts, last_error from public.documents where id = $1", [docA]);
    expect(row).toEqual({ status: "uploaded", attempts: 1, last_error: "quota_exceeded" });
    await asService("update public.documents set attempts = 5 where id = $1", [docA]);
    expect(await claim(docA, A)).toEqual([]);
    await fails(as(A, "select public.document_requeue($1, $2, 'x')", [docA, A]));
  });
});

describe("cupo de lecturas", () => {
  const take = (user: string, limit: number, period: string) => asService<{ r: number }>("select public.document_consume_ocr($1, $2, $3) as r", [user, limit, period]).then((r) => r[0].r);

  it("prueba gratuita: 3 en total, atómico, y la devolución nunca baja de cero", async () => {
    expect([await take(B, 3, "trial"), await take(B, 3, "trial"), await take(B, 3, "trial"), await take(B, 3, "trial")]).toEqual([2, 1, 0, -1]);
    await asService("select public.document_refund_ocr($1, 'trial')", [B]);
    expect(await take(B, 3, "trial")).toBe(0);
    for (let i = 0; i < 5; i++) await asService("select public.document_refund_ocr($1, 'trial')", [B]);
    const [row] = await asService<{ value: string }>("select value from public.usage_counters where user_id = $1 and period = 'trial' and metric = 'ocr_docs'", [B]);
    expect(Number(row.value)).toBe(0);
  });

  it("mensual por periodo; límite 0 no consume; periodo inválido o llamada del cliente: error", async () => {
    expect(await take(A, 30, "2026-12")).toBe(29);
    expect(await take(A, 0, "2026-12")).toBe(-1);
    await fails(take(A, 30, "todo"));
    await fails(as(A, "select public.document_consume_ocr($1, 1000, 'trial')", [A]));
    await fails(as(A, "select public.document_refund_ocr($1, 'trial')", [A]));
    // El usuario ve su consumo (para mostrar «te quedan…»), pero no lo modifica.
    expect(await as<{ value: string }>(A, "select value from public.usage_counters where metric = 'ocr_docs'")).toHaveLength(1);
    await fails(as(A, "update public.usage_counters set value = 0 where user_id = $1", [A]));
  });
});

describe("reglas de clasificación", () => {
  it("cada uno las suyas: alta, cambio de categoría y borrado; nada sobre las de otro", async () => {
    await as(A, "insert into public.document_rules (owner_id, issuer_tax_id, issuer_name, category) values ($1, 'B12345674', 'Gasolinera', 'vehiculo')", [A]);
    await fails(as(A, "insert into public.document_rules (owner_id, issuer_tax_id, category) values ($1, 'B12345674', 'vehiculo')", [B]));
    await fails(as(A, "insert into public.document_rules (owner_id, issuer_tax_id, category) values ($1, 'A58818501', 'joyeria')", [A]));
    await fails(as(A, "insert into public.document_rules (owner_id, issuer_tax_id, category) values ($1, 'b-123', 'otros')", [A]));
    expect(await as(B, "select id from public.document_rules")).toEqual([]);
    await as(B, "delete from public.document_rules");
    await as(A, "update public.document_rules set category = 'gestoria'");
    expect(await as(A, "select category from public.document_rules")).toEqual([{ category: "gestoria" }]);
    await fails(as(A, "update public.document_rules set owner_id = $1", [B]));
    await as(A, "delete from public.document_rules");
    expect(await as(A, "select id from public.document_rules")).toEqual([]);
  });

  it("con segundo factor verificado hace falta sesión aal2", async () => {
    await fails(as(M, "insert into public.document_rules (owner_id, issuer_tax_id, category) values ($1, 'B12345674', 'otros')", [M]));
    await as(M, "insert into public.document_rules (owner_id, issuer_tax_id, category) values ($1, 'B12345674', 'otros')", [M], "aal2");
    expect(await as(M, "select id from public.document_rules")).toEqual([]);
    expect(await as(M, "select id from public.document_rules", [], "aal2")).toHaveLength(1);
  });
});

describe("registro de consumo", () => {
  it("solo service_role escribe; el cliente no lo lee (solo administración); sin contenido del documento", async () => {
    await asService("insert into public.document_usage (user_id, document_id, model, effort, attempt, status, input_tokens, output_tokens, cost_micro_usd, cost_micro_eur) values ($1, $2, 'claude-haiku-5-5', 'low', 1, 'ok', 3000, 900, 750, 675)", [A, docA]);
    expect(await as(A, "select * from public.document_usage")).toEqual([]);
    await fails(as(A, "insert into public.document_usage (model, effort, attempt, status) values ('x', 'low', 1, 'ok')"));
    const cols = await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'document_usage'");
    expect(cols.rows.map((c) => c.column_name)).not.toEqual(expect.arrayContaining(["extraction", "content", "text"]));
  });
});
