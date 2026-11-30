/**
 * RLS y topes de las tablas de alertas y simulaciones guardadas (migración 20261201000000),
 * sobre las migraciones reales en PGlite.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
let db: PGlite;

async function as<T>(userId: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal: "aal1", role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const fails = (userId: string | null, sql: string, params: unknown[] = []) => expect(as(userId, sql, params)).rejects.toThrow();

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
}, 60_000);

describe("deadline_alerts", () => {
  it("cada usuario solo ve y gestiona sus alertas", async () => {
    await as(A, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '303', 5)`, [A]);
    await as(B, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '303', 2)`, [B]);
    expect((await as<{ days_before: number }>(A, `select days_before from public.deadline_alerts`)).map((r) => r.days_before)).toEqual([5]);
    expect((await as<{ days_before: number }>(B, `select days_before from public.deadline_alerts`)).map((r) => r.days_before)).toEqual([2]);
    // B no modifica ni borra la de A (0 filas)
    await as(B, `update public.deadline_alerts set days_before = 1 where owner_id = $1`, [A]);
    await as(B, `delete from public.deadline_alerts where owner_id = $1`, [A]);
    expect((await as<{ days_before: number }>(A, `select days_before from public.deadline_alerts`))[0].days_before).toBe(5);
  });

  it("no se crea una alerta a nombre de otro ni como anónimo", async () => {
    await fails(A, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '130', 3)`, [B]);
    await fails(null, `select * from public.deadline_alerts`);
  });

  it("una alerta por modelo y usuario; días y modelo acotados", async () => {
    await fails(A, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '303', 7)`, [A]);
    await fails(A, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '130', 61)`, [A]);
    await fails(A, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '130', -1)`, [A]);
    await fails(A, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, 'abc', 3)`, [A]);
  });

  it("solo se puede cambiar days_before (no el titular ni el modelo)", async () => {
    await as(A, `update public.deadline_alerts set days_before = 9 where model = '303'`);
    await fails(A, `update public.deadline_alerts set owner_id = $1 where model = '303'`, [B]);
    await fails(A, `update public.deadline_alerts set model = '130' where model = '303'`);
  });

  it("el upsert directo (el que genera PostgREST) falla con los grants reales; la función save_deadline_alerts sí funciona", async () => {
    await db.exec(`delete from public.deadline_alerts`);
    await fails(A, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '303', 2) on conflict (owner_id, model) do update set owner_id = excluded.owner_id, model = excluded.model, days_before = excluded.days_before`, [A]);
    // Crear, actualizar y mezclar en una sola llamada, como el usuario autenticado.
    await as(A, `select public.save_deadline_alerts(array['303', '130'], array[3, 7]::smallint[])`);
    await as(A, `select public.save_deadline_alerts(array['303', '111'], array[10, 1]::smallint[])`);
    const rows = await as<{ model: string; days_before: number }>(A, `select model, days_before from public.deadline_alerts order by model`);
    expect(rows).toEqual([{ model: "111", days_before: 1 }, { model: "130", days_before: 7 }, { model: "303", days_before: 10 }]);
  });

  it("save_deadline_alerts nunca escribe a nombre de otro, ni como anónimo, ni con datos inválidos", async () => {
    await db.exec(`delete from public.deadline_alerts`);
    await as(B, `select public.save_deadline_alerts(array['303'], array[5]::smallint[])`);
    // La función no admite titular: siempre es quien llama.
    expect((await as(A, `select * from public.deadline_alerts`))).toHaveLength(0);
    expect((await as<{ owner_id: string }>(B, `select owner_id from public.deadline_alerts`))[0].owner_id).toBe(B);
    await fails(null, `select public.save_deadline_alerts(array['303'], array[5]::smallint[])`);
    await fails(A, `select public.save_deadline_alerts(array['303'], array[99]::smallint[])`);
    await fails(A, `select public.save_deadline_alerts(array['abc'], array[5]::smallint[])`);
    await fails(A, `select public.save_deadline_alerts(array['303', '130'], array[5]::smallint[])`);
    // Una actualización por la función no puede mover la fila de otro usuario.
    await as(A, `select public.save_deadline_alerts(array['303'], array[1]::smallint[])`);
    expect((await as<{ days_before: number }>(B, `select days_before from public.deadline_alerts`))[0].days_before).toBe(5);
  });

  it("tope de 30 alertas por usuario", async () => {
    await db.exec(`delete from public.deadline_alerts`);
    for (let n = 0; n < 30; n += 1) await as(A, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, $2, 1)`, [A, String(100 + n)]);
    await fails(A, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '999', 1)`, [A]);
    // El tope es por usuario: otro usuario sigue pudiendo crear.
    await as(B, `insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '999', 1)`, [B]);
  });
});

describe("simulations (simulaciones guardadas)", () => {
  const ins = `insert into public.simulations (owner_id, tool_id, input, result, calculation_id, ruleset_version, title) values ($1, 'irpf', '{}', '{}', 'calc_x', '2026@1', $2)`;
  // El alta la hace la acción de servidor con service_role (aquí, el rol propietario de la conexión, que no pasa por RLS ni por GRANT).
  const asService = (owner: string, title: string) => db.query(ins, [owner, title]);

  it("el cliente autenticado ya no puede insertar ni modificar simulaciones (resultado inventado)", async () => {
    await fails(A, ins, [A, "a mano"]);
    await asService(A, "A1");
    await fails(A, `update public.simulations set result = '{"falso":true}' where owner_id = $1`, [A]);
    await fails(A, `update public.simulations set title = 'x' where owner_id = $1`, [A]);
  });

  it("aislamiento entre usuarios: cada uno lee y borra solo las suyas", async () => {
    await asService(B, "B1");
    expect((await as<{ title: string }>(A, `select title from public.simulations`)).map((r) => r.title)).toEqual(["A1"]);
    await as(B, `delete from public.simulations where owner_id = $1`, [A]);
    expect(await as(A, `select 1 from public.simulations`)).toHaveLength(1);
    await as(A, `delete from public.simulations where owner_id = $1`, [A]);
    expect(await as(A, `select 1 from public.simulations`)).toHaveLength(0);
  });

  it("tope de 100 simulaciones por usuario (también para el alta de servidor)", async () => {
    await db.exec(`delete from public.simulations`);
    await db.exec(`insert into public.simulations (owner_id, tool_id, input, result, calculation_id, ruleset_version) select '${A}', 'irpf', '{}', '{}', 'c', 'r' from generate_series(1, 100)`);
    await expect(asService(A, "una más")).rejects.toThrow();
    await asService(B, "otro usuario");
  });
});

describe("profiles.reta_base_monthly", () => {
  it("el titular la fija dentro de rango; fuera de rango o de otro, no", async () => {
    await as(A, `update public.profiles set reta_base_monthly = 960.78 where id = $1`, [A]);
    expect((await as<{ reta_base_monthly: string }>(A, `select reta_base_monthly from public.profiles where id = $1`, [A]))[0].reta_base_monthly).toBe("960.78");
    await fails(A, `update public.profiles set reta_base_monthly = 10 where id = $1`, [A]);
    await fails(A, `update public.profiles set reta_base_monthly = 20000 where id = $1`, [A]);
    await as(B, `update public.profiles set reta_base_monthly = 1500 where id = $1`, [A]); // 0 filas: RLS
    expect((await as<{ reta_base_monthly: string }>(A, `select reta_base_monthly from public.profiles where id = $1`, [A]))[0].reta_base_monthly).toBe("960.78");
  });
});
