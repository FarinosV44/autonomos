/**
 * Migración 20261201000600 (asistente fiscal): RLS por titular, altas solo con service_role, segundo factor exigido,
 * registro de consumo solo para administración y cupo mensual atómico. Sobre PGlite con las migraciones reales.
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
let convA: string;

async function as<T>(userId: string | null, sql: string, params: unknown[] = [], aal = "aal1"): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config($$request.jwt.claims$$, $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config($$request.jwt.claims$$, $1, true)`, [JSON.stringify({ role: "service_role" })]);
    await tx.query(`set local role service_role`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const fails = (p: Promise<unknown>) => expect(p).rejects.toThrow();

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, M]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, $$verified$$)`, [M]);
  for (const id of [A, B, M]) {
    const [c] = await asService<{ id: string }>(`insert into public.assistant_conversations (owner_id, title) values ($1, $$Consulta$$) returning id`, [id]);
    await asService(`insert into public.assistant_messages (conversation_id, owner_id, role, content) values ($1, $2, $$user$$, $$hola$$)`, [c.id, id]);
    await asService(`insert into public.assistant_usage (user_id, conversation_id, model, effort, api_calls, input_tokens, status) values ($1, $2, $$claude-opus-5-5$$, $$low$$, 1, 100, $$ok$$)`, [id, c.id]);
    if (id === A) convA = c.id;
  }
}, 60_000);

describe("conversaciones y mensajes", () => {
  it("cada usuario solo ve lo suyo; el anónimo nada", async () => {
    expect(await as(A, `select owner_id from public.assistant_conversations`)).toEqual([{ owner_id: A }]);
    expect((await as<{ owner_id: string }>(B, `select owner_id from public.assistant_messages`)).map((r) => r.owner_id)).toEqual([B]);
    await fails(as(null, `select * from public.assistant_conversations`));
  });

  it("el usuario no puede escribir mensajes ni conversaciones (solo el servidor con service_role)", async () => {
    await fails(as(A, `insert into public.assistant_messages (conversation_id, owner_id, role, content) values ($1, $2, $$assistant$$, $$falso$$)`, [convA, A]));
    await fails(as(A, `insert into public.assistant_conversations (owner_id, title) values ($1, $$x$$)`, [A]));
    await fails(as(A, `update public.assistant_messages set content = $$x$$`));
  });

  it("un mensaje no puede colgar de la conversación de otro titular", async () => {
    await fails(asService(`insert into public.assistant_messages (conversation_id, owner_id, role, content) values ($1, $2, $$user$$, $$x$$)`, [convA, B]));
  });

  it("borrar: solo las propias, y se llevan sus mensajes; el consumo queda sin conversación", async () => {
    await as(B, `delete from public.assistant_conversations where id = $1`, [convA]);
    expect(await as(A, `select id from public.assistant_conversations`)).toHaveLength(1);
    await as(A, `delete from public.assistant_conversations where id = $1`, [convA]);
    expect(await as(A, `select id from public.assistant_messages`)).toHaveLength(0);
    const [u] = await asService<{ conversation_id: string | null }>(`select conversation_id from public.assistant_usage where user_id = $1`, [A]);
    expect(u.conversation_id).toBeNull();
  });

  it("con segundo factor verificado hace falta sesión aal2", async () => {
    expect(await as(M, `select id from public.assistant_conversations`)).toEqual([]);
    expect(await as(M, `select id from public.assistant_conversations`, [], "aal2")).toHaveLength(1);
  });

  it("el registro de consumo no lo lee el cliente ni contiene texto de los mensajes", async () => {
    expect(await as(B, `select * from public.assistant_usage`)).toEqual([]);
    const cols = await db.query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = $$assistant_usage$$`);
    expect(cols.rows.map((c) => c.column_name)).not.toContain("content");
  });
});

describe("cupo mensual", () => {
  it("consume de forma atómica hasta el límite y no pasa de ahí", async () => {
    const take = async () => (await asService<{ r: number }>(`select public.assistant_consume_message($1, 3) as r`, [B]))[0].r;
    expect([await take(), await take(), await take(), await take()]).toEqual([2, 1, 0, -1]);
    const [row] = await asService<{ value: string }>(`select value from public.usage_counters where user_id = $1 and metric = $$assistant_messages$$`, [B]);
    expect(Number(row.value)).toBe(3);
    await asService(`select public.assistant_refund_message($1)`, [B]);
    expect(await take()).toBe(0);
    expect((await asService<{ r: number }>(`select public.assistant_consume_message($1, 0) as r`, [A]))[0].r).toBe(-1);
  });

  it("solo service_role puede consumir o devolver cupo", async () => {
    await fails(as(A, `select public.assistant_consume_message($1, 1000)`, [A]));
    await fails(as(A, `select public.assistant_refund_message($1)`, [A]));
    await fails(as(null, `select public.assistant_consume_message($1, 1000)`, [A]));
  });
});
