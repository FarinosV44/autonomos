/**
 * Migración 20261201000600 (asistente fiscal): RLS por titular, altas solo con service_role, segundo factor exigido,
 * registro de consumo solo para administración, cupo mensual atómico, aviso reconocido en servidor y esfuerzo por
 * conversación. Migración 20261201000700: límite diario atómico de expedientes y alta con mensaje en una transacción.
 * Sobre PGlite con las migraciones reales.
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

describe("aviso del asistente (reconocimiento en servidor)", () => {
  const notice = async (id: string) => (await asService<{ at: string | null }>(`select assistant_notice_accepted_at as at from public.profiles where id = $1`, [id]))[0].at;

  it("solo con la función: el usuario no puede fijar la columna a mano y el anónimo no puede llamarla", async () => {
    await fails(as(A, `update public.profiles set assistant_notice_accepted_at = now() where id = $1`, [A]));
    await fails(as(null, `select public.accept_assistant_notice()`));
    expect(await notice(A)).toBeNull();
    expect((await as<{ ok: boolean }>(A, `select public.accept_assistant_notice() as ok`))[0].ok).toBe(true);
    const first = await notice(A);
    expect(first).not.toBeNull();
    // Idempotente: no mueve la fecha del primer reconocimiento.
    await as(A, `select public.accept_assistant_notice()`);
    expect(await notice(A)).toEqual(first);
    expect(await notice(B)).toBeNull();
  });

  it("con segundo factor verificado exige sesión aal2", async () => {
    expect((await as<{ ok: boolean }>(M, `select public.accept_assistant_notice() as ok`))[0].ok).toBe(false);
    expect(await notice(M)).toBeNull();
    expect((await as<{ ok: boolean }>(M, `select public.accept_assistant_notice() as ok`, [], "aal2"))[0].ok).toBe(true);
  });
});

describe("esfuerzo de la conversación", () => {
  it("por defecto medium; solo low o medium", async () => {
    const [c] = await asService<{ effort: string }>(`insert into public.assistant_conversations (owner_id, title) values ($1, $$x$$) returning effort`, [B]);
    expect(c.effort).toBe("medium");
    await fails(asService(`insert into public.assistant_conversations (owner_id, title, effort) values ($1, $$x$$, $$high$$)`, [B]));
  });
});

describe("expedientes: límite diario atómico (20261201000700)", () => {
  const C = "dddddddd-dddd-dddd-dddd-dddddddddddd";
  const D = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
  const open = (id: string, body = "Necesito ayuda con el 303 de este trimestre.") =>
    as<{ id: string }>(id, `select public.open_client_case($$asistente-fiscal$$, $$Consulta$$, $1) as id`, [body]);
  const count = async (id: string) => Number((await asService<{ n: string }>(`select count(*) as n from public.cases where client_id = $1`, [id]))[0].n);

  beforeAll(async () => {
    for (const id of [C, D]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  });

  it("open_client_case crea expediente y primer mensaje del usuario de la sesión, juntos", async () => {
    const [r] = await open(C);
    const msgs = await asService<{ author_id: string; client_id: string }>(
      `select m.author_id, c.client_id from public.case_messages m join public.cases c on c.id = m.case_id where c.id = $1`,
      [r.id],
    );
    expect(msgs).toEqual([{ author_id: C, client_id: C }]);
  });

  it("si el mensaje no es válido no queda un expediente huérfano", async () => {
    const before = await count(C);
    await fails(open(C, ""));
    expect(await count(C)).toBe(before);
  });

  it("tope de 3 en 24 horas por cliente, por cualquier camino (función o INSERT directo)", async () => {
    await open(C);
    await as(C, `insert into public.cases (client_id, service_id, title) values ($1, $$otro$$, $$Directo$$)`, [C]);
    expect(await count(C)).toBe(3);
    await expect(open(C)).rejects.toThrow(/case_daily_limit/);
    await expect(as(C, `insert into public.cases (client_id, service_id, title) values ($1, $$otro$$, $$Directo$$)`, [C])).rejects.toThrow(/case_daily_limit/);
    expect(await count(C)).toBe(3);
    // Otro cliente no se ve afectado; el servidor (service_role) tampoco cuenta para el límite del cliente.
    await open(D);
    await asService(`insert into public.cases (client_id, service_id, title) values ($1, $$alta$$, $$Desde administración$$)`, [C]);
    expect(await count(C)).toBe(4);
  });

  it("no se puede abrir un expediente a nombre de otro ni sin sesión", async () => {
    await fails(as(D, `insert into public.cases (client_id, service_id, title) values ($1, $$x$$, $$x$$)`, [C]));
    await fails(as(null, `select public.open_client_case($$x$$, $$x$$, $$x$$)`));
  });
});
