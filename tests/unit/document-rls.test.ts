/**
 * Migraciones 20261201001300 y 20261201001400 (lectura de documentos con IA), sobre PGlite con TODAS las migraciones
 * reales: solo el servidor da de alta documentos y sube archivos; ruta <titular>/<uuid>.<ext> obligatoria en los
 * verificados; el usuario no escribe estado ni resultado; nadie ve lo de otro; un duplicado no apunta a lo ajeno; reclamar
 * es atómico, exige documento verificado y da un testigo; cupo atómico (mes y prueba gratuita); tope diario de llamadas y
 * coste; reglas del titular con segundo factor; consumo solo para administración; aviso de la lectura reconocido en servidor.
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
let seq = 0;
const uuidPath = (owner: string) => owner + "/" + "00000000-0000-4000-8000-" + String(++seq).padStart(12, "0") + ".jpg";
const INSERT = "insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256, verified_at) values ($1, $2, 'ticket.jpg', 'image/jpeg', 1000, $3, $4) returning id";
/** Alta como la hace el servidor tras comprobar el archivo (verificado). */
const newDoc = async (owner: string, verified = true) => (await asService<{ id: string }>(INSERT, [owner, uuidPath(owner), "sha-" + owner + "-" + ++seq, verified ? new Date().toISOString() : null]))[0].id;

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, M]) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, id + "@example.test"]);
  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [M]);
  docA = await newDoc(A);
  docB = await newDoc(B);
}, 60_000);

describe("documentos: solo el servidor da de alta y sube", () => {
  it("el cliente no puede dar de alta documentos ni subir archivos al bucket, ni en su carpeta", async () => {
    await fails(as(A, "insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x', 'image/jpeg', 1, 'y')", [A, uuidPath(A)]));
    await fails(as(A, "insert into storage.objects (bucket_id, name) values ('documents', $1)", [uuidPath(A)]));
  });

  it("no puede escribir estado, resultado, verificación, testigo ni cupo contado", async () => {
    for (const set of ["status = 'confirmed'", "extraction = '{}'::jsonb", "quota_counted_at = now()", "verified_at = now()", "lease_token = gen_random_uuid()"]) {
      await fails(as(A, "update public.documents set " + set + " where id = $1", [docA]));
    }
  });

  it("un documento verificado exige la ruta <titular>/<uuid>.<ext> (ni otra carpeta ni otro nombre)", async () => {
    const ins = (owner: string, p: string) => asService(INSERT, [owner, p, "sha-x-" + ++seq, new Date().toISOString()]);
    await fails(ins(A, A + "/factura.jpg"));
    await fails(ins(A, B + "/00000000-0000-4000-8000-000000000999.jpg"));
    await fails(ins(A, A + "/00000000-0000-4000-8000-000000000999.exe"));
    await fails(ins(A, A + "/../00000000-0000-4000-8000-000000000999.jpg"));
    await ins(A, A + "/00000000-0000-4000-8000-000000000999.pdf");
  });

  it("nadie ve ni toca los documentos de otro", async () => {
    expect(await as(B, "select id from public.documents where id = $1", [docA])).toEqual([]);
    await as(B, "update public.documents set original_name = 'robado' where id = $1", [docA]);
    expect((await asService<{ original_name: string }>("select original_name from public.documents where id = $1", [docA]))[0].original_name).toBe("ticket.jpg");
  });

  it("los nuevos estados y motivos de error se admiten; uno inventado no", async () => {
    for (const s of ["validated", "duplicate", "archived", "needs_review", "confirmed"]) await asService("update public.documents set status = $1 where id = $2", [s, docB]);
    await fails(asService("update public.documents set status = 'borrado' where id = $1", [docB]));
    for (const e of ["invalid_file", "daily_limit", "consent_required", "save_failed"]) await asService("update public.documents set last_error = $1 where id = $2", [e, docB]);
    await fails(asService("update public.documents set last_error = 'otro' where id = $1", [docB]));
    await asService("update public.documents set status = 'uploaded', last_error = null where id = $1", [docB]);
  });

  it("un duplicado no puede apuntar a un documento de otro titular", async () => {
    const second = await newDoc(A);
    await asService("update public.documents set duplicate_of = $1 where id = $2", [docA, second]);
    await fails(asService("update public.documents set duplicate_of = $1 where id = $2", [docB, second]));
  });

  it("con segundo factor verificado hace falta sesión aal2 para verlos", async () => {
    await newDoc(M);
    expect(await as(M, "select id from public.documents")).toEqual([]);
    expect(await as(M, "select id from public.documents", [], "aal2")).toHaveLength(1);
  });
});

describe("reclamar un documento para leerlo (atómico, con testigo)", () => {
  const claim = (doc: string, owner: string) => asService<{ doc_id: string; doc_attempts: number; doc_lease: string; doc_size: number }>("select * from public.document_claim($1, $2, 300, 5)", [doc, owner]);

  it("solo service_role, del titular y verificado por el servidor", async () => {
    await fails(as(A, "select * from public.document_claim($1, $2, 300, 5)", [docA, A]));
    expect(await claim(docA, B)).toEqual([]);
    const legacy = await newDoc(A, false);
    expect(await claim(legacy, A)).toEqual([]);
  });

  it("idempotente y con testigo; atascado más de N segundos se vuelve a reclamar con otro testigo", async () => {
    const [first] = await claim(docA, A);
    expect(first).toMatchObject({ doc_id: docA, doc_attempts: 1, doc_size: 1000 });
    expect(first.doc_lease).toMatch(/^[0-9a-f-]{36}$/);
    expect(await claim(docA, A)).toEqual([]);
    await asService("update public.documents set processing_started_at = now() - interval '10 minutes' where id = $1", [docA]);
    const [again] = await claim(docA, A);
    expect(again.doc_attempts).toBe(2);
    expect(again.doc_lease).not.toBe(first.doc_lease);
    // Quien tenía el testigo viejo no puede devolverlo a pendiente.
    expect((await asService<{ r: boolean }>("select public.document_requeue($1, $2, $3, 'daily_limit') as r", [docA, A, first.doc_lease]))[0].r).toBe(false);
    expect((await asService<{ r: boolean }>("select public.document_requeue($1, $2, $3, 'daily_limit') as r", [docA, A, again.doc_lease]))[0].r).toBe(true);
    const [row] = await asService<{ status: string; attempts: number; last_error: string; lease_token: string | null }>("select status, attempts, last_error, lease_token from public.documents where id = $1", [docA]);
    expect(row).toEqual({ status: "uploaded", attempts: 1, last_error: "daily_limit", lease_token: null });
  });

  it("los intentos son de por vida: agotados, ya no se reclama", async () => {
    await asService("update public.documents set attempts = 5 where id = $1", [docA]);
    expect(await claim(docA, A)).toEqual([]);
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
    expect(await as(A, "select value from public.usage_counters where metric = 'ocr_docs'")).toHaveLength(1);
    await fails(as(A, "update public.usage_counters set value = 0 where user_id = $1", [A]));
  });
});

describe("tope diario por usuario (llamadas y coste)", () => {
  const reserve = (user: string, calls: number, cost: number) => asService<{ r: boolean }>("select public.document_reserve_call($1, $2, $3) as r", [user, calls, cost]).then((r) => r[0].r);

  it("llamadas: atómico hasta el tope; coste: al llegar al tope ya no se reserva", async () => {
    expect([await reserve(B, 2, 1_000_000), await reserve(B, 2, 1_000_000), await reserve(B, 2, 1_000_000)]).toEqual([true, true, false]);
    expect(await reserve(M, 100, 1000)).toBe(true);
    await asService("select public.document_add_cost($1, 1500)", [M]);
    expect(await reserve(M, 100, 1000)).toBe(false);
  });

  it("solo service_role", async () => {
    await fails(as(A, "select public.document_reserve_call($1, 1000, 1000000)", [A]));
    await fails(as(A, "select public.document_add_cost($1, -999999)", [A]));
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

describe("registro de consumo y aviso de la lectura con IA", () => {
  it("consumo: solo service_role escribe; el cliente no lo lee (solo administración)", async () => {
    await asService("insert into public.document_usage (user_id, document_id, model, effort, attempt, status, input_tokens, output_tokens, cost_micro_usd, cost_micro_eur) values ($1, $2, 'claude-haiku-5-5', 'low', 1, 'ok', 3000, 900, 750, 675)", [A, docA]);
    expect(await as(A, "select * from public.document_usage")).toEqual([]);
    await fails(as(A, "insert into public.document_usage (model, effort, attempt, status) values ('x', 'low', 1, 'ok')"));
  });

  it("aviso: solo con la función (hora del servidor), idempotente; el anónimo no; con segundo factor, aal2", async () => {
    const at = async (id: string) => (await asService<{ at: string | null }>("select document_ai_notice_accepted_at as at from public.profiles where id = $1", [id]))[0].at;
    await fails(as(A, "update public.profiles set document_ai_notice_accepted_at = now() where id = $1", [A]));
    await fails(as(null, "select public.accept_document_ai_notice()"));
    expect((await as<{ ok: boolean }>(A, "select public.accept_document_ai_notice() as ok"))[0].ok).toBe(true);
    const first = await at(A);
    expect(first).not.toBeNull();
    await as(A, "select public.accept_document_ai_notice()");
    expect(await at(A)).toEqual(first);
    expect((await as<{ ok: boolean }>(M, "select public.accept_document_ai_notice() as ok"))[0].ok).toBe(false);
    expect(await at(M)).toBeNull();
  });
});
