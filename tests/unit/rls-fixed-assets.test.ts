/**
 * Migración 20261202000200: bienes amortizables (fixed_assets) con RLS de titular, segundo factor exigido, vínculo opcional
 * a una factura RECIBIDA propia, límites de rango y tope de 500 bienes por titular. Sobre las migraciones reales en PGlite.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-0000-0000-0000-0000000000a1";
const B = "bbbbbbbb-0000-0000-0000-0000000000b1";
const M = "cccccccc-0000-0000-0000-0000000000c1"; // con segundo factor verificado
let db: PGlite;
let aReceived: string;
let aIssued: string;
let bReceived: string;

async function as<T>(userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const asService = <T,>(sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "service_role" })]);
    await tx.query(`set local role service_role`);
    return (await tx.query<T>(sql, params)).rows;
  });

const insert = (owner: string, o: { name?: string; kind?: string; date?: string; base?: number | string; use?: number; invoice?: string | null; coef?: number | null; units?: number } = {}) =>
  `insert into public.fixed_assets (owner_id, name, kind, in_service_date, base_cents, business_use_percent, invoice_id, coefficient_percent, units)
   values ('${owner}', '${o.name ?? "Portátil"}', '${o.kind ?? "equipos_informaticos"}', '${o.date ?? "2026-03-15"}', ${o.base ?? 150000}, ${o.use ?? 100}, ${o.invoice ? `'${o.invoice}'` : "null"}, ${o.coef ?? "null"}, ${o.units ?? 1}) returning id`;

async function invoice(owner: string, direction: "issued" | "received", status = "confirmed") {
  const r = await db.query<{ id: string }>(
    `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status) values ($1, $2, $3, '2026-02-10', 100000, 21000, 121000, $4) returning id`,
    [owner, direction, `T-${Math.random().toString(36).slice(2, 8)}`, status],
  );
  return r.rows[0].id;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, M]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [M]);
  aReceived = await invoice(A, "received");
  aIssued = await invoice(A, "issued");
  bReceived = await invoice(B, "received");
}, 60_000);

describe("fixed_assets: aislamiento por titular", () => {
  it("cada titular crea, ve, edita y borra solo lo suyo", async () => {
    const [mine] = await as<{ id: string }>(A, "aal1", insert(A, { name: "De Ana" }));
    await as(B, "aal1", insert(B, { name: "De Beto" }));
    expect((await as<{ name: string }>(A, "aal1", `select name from public.fixed_assets`)).map((r) => r.name)).toEqual(["De Ana"]);
    expect((await as<{ name: string }>(B, "aal1", `select name from public.fixed_assets`)).map((r) => r.name)).toEqual(["De Beto"]);
    // B no puede ni editar ni borrar el de A (0 filas afectadas), y A sí el suyo.
    expect(await as(B, "aal1", `update public.fixed_assets set name = 'robado' where id = $1 returning id`, [mine.id])).toEqual([]);
    expect(await as(B, "aal1", `delete from public.fixed_assets where id = $1 returning id`, [mine.id])).toEqual([]);
    expect(await as(A, "aal1", `update public.fixed_assets set name = 'Editado' where id = $1 returning id`, [mine.id])).toHaveLength(1);
    expect(await as(A, "aal1", `delete from public.fixed_assets where id = $1 returning id`, [mine.id])).toHaveLength(1);
  });

  it("no se puede crear un bien a nombre de otro ni pasarle uno propio a otro", async () => {
    await expect(as(B, "aal1", insert(A))).rejects.toThrow();
    const [mine] = await as<{ id: string }>(A, "aal1", insert(A, { name: "Mío" }));
    await expect(as(A, "aal1", `update public.fixed_assets set owner_id = $1 where id = $2`, [B, mine.id])).rejects.toThrow();
    await as(A, "aal1", `delete from public.fixed_assets where id = $1`, [mine.id]);
  });

  it("grants por columna: ni id, ni created_at, ni updated_at, ni owner_id se escriben desde el cliente", async () => {
    // Alta con id, created_at o updated_at propios: sin permiso de columna.
    for (const col of ["id", "created_at", "updated_at"]) {
      const value = col === "id" ? "gen_random_uuid()" : "now()";
      await expect(as(A, "aal1", `insert into public.fixed_assets (owner_id, ${col}, name, kind, in_service_date, base_cents) values ($1, ${value}, 'X', 'otros', '2026-01-01', 100)`, [A]), col).rejects.toThrow(/permission denied/i);
    }
    const [mine] = await as<{ id: string }>(A, "aal1", insert(A, { name: "Columnas" }));
    for (const set of ["id = gen_random_uuid()", "created_at = now()", "updated_at = now()", `owner_id = '${B}'`]) {
      await expect(as(A, "aal1", `update public.fixed_assets set ${set} where id = $1`, [mine.id]), set).rejects.toThrow(/permission denied/i);
    }
    // Lo editable sigue siéndolo.
    expect(await as(A, "aal1", `update public.fixed_assets set name = 'Renombrado', business_use_percent = 50 where id = $1 returning id`, [mine.id])).toHaveLength(1);
    await as(A, "aal1", `delete from public.fixed_assets where id = $1`, [mine.id]);
  });

  it("sin sesión (anon) no se lee ni se escribe", async () => {
    await expect(as(null, "aal1", `select * from public.fixed_assets`)).rejects.toThrow();
    await expect(as(null, "aal1", insert(A))).rejects.toThrow();
  });

  it("service_role (tareas del servidor) sí accede", async () => {
    expect((await asService(`select id from public.fixed_assets`)).length).toBeGreaterThanOrEqual(1);
  });
});

describe("fixed_assets: vínculo con la factura de compra", () => {
  it("acepta una factura RECIBIDA propia y no admite la de otro titular ni una emitida", async () => {
    const [ok] = await as<{ id: string }>(A, "aal1", insert(A, { name: "Con factura", invoice: aReceived }));
    expect(ok.id).toBeTruthy();
    await expect(as(A, "aal1", insert(A, { name: "Ajena", invoice: bReceived }))).rejects.toThrow();
    await expect(as(A, "aal1", insert(A, { name: "Emitida", invoice: aIssued }))).rejects.toThrow();
    // Tampoco al editar: no se puede reapuntar el bien a una factura ajena.
    await expect(as(A, "aal1", `update public.fixed_assets set invoice_id = $1 where id = $2`, [bReceived, ok.id])).rejects.toThrow();
  });

  it("una factura solo se vincula a un bien", async () => {
    await expect(as(A, "aal1", insert(A, { name: "Duplicado", invoice: aReceived }))).rejects.toThrow(/duplicate|unique|fixed_assets_invoice_uidx/i);
  });

  it("si se borra la factura, el bien se queda sin vínculo (no se borra)", async () => {
    const draft = await invoice(A, "received", "draft");
    const [asset] = await as<{ id: string }>(A, "aal1", insert(A, { name: "Borrador", invoice: draft }));
    await db.query(`delete from public.invoices where id = $1`, [draft]);
    const r = await db.query<{ invoice_id: string | null }>(`select invoice_id from public.fixed_assets where id = $1`, [asset.id]);
    expect(r.rows[0].invoice_id).toBeNull();
  });
});

describe("fixed_assets: límites de rango", () => {
  it("rechaza importes, porcentajes, tipos, fechas y unidades fuera de rango", async () => {
    for (const bad of [
      insert(A, { base: 0 }),
      insert(A, { base: 10_000_000_001 }),
      insert(A, { use: 101 }),
      insert(A, { use: -1 }),
      insert(A, { kind: "terreno" }),
      insert(A, { date: "1999-12-31" }),
      insert(A, { date: "2101-01-01" }),
      insert(A, { name: "   " }),
      insert(A, { coef: 0 }),
      insert(A, { coef: 101 }),
      insert(A, { units: 0 }),
    ]) await expect(as(A, "aal1", bad), bad).rejects.toThrow();
    expect(await as(A, "aal1", `select 1 from public.fixed_assets where name = 'Portátil'`)).toEqual([]);
  });
});

describe("fixed_assets: segundo factor exigido", () => {
  it("con factor verificado y sesión aal1 no se lee ni se escribe; con aal2, sí", async () => {
    await as(M, "aal2", insert(M, { name: "Con MFA" }));
    expect(await as(M, "aal1", `select id from public.fixed_assets`)).toEqual([]);
    await expect(as(M, "aal1", insert(M))).rejects.toThrow();
    expect(await as(M, "aal1", `delete from public.fixed_assets returning id`)).toEqual([]);
    expect(await as(M, "aal2", `select id from public.fixed_assets`)).toHaveLength(1);
  });
});

describe("fixed_assets: tope de bienes por titular", () => {
  it("el bien 501 de un titular se rechaza y otro titular no se ve afectado", async () => {
    const owner = "dddddddd-0000-0000-0000-0000000000d1";
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [owner, `${owner}@example.test`]);
    await db.query(`insert into public.fixed_assets (owner_id, name, kind, in_service_date, base_cents) select $1, 'Bien ' || g, 'otros', date '2026-01-01', 1000 from generate_series(1, 500) g`, [owner]);
    await expect(as(owner, "aal1", insert(owner, { name: "Bien 501" }))).rejects.toThrow(/fixed_assets_limit/);
    expect(await as(B, "aal1", insert(B, { name: "Sigue pudiendo" }))).toHaveLength(1);
  });
});
