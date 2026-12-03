/**
 * La exportación contra el ESQUEMA REAL (PGlite con todas las migraciones), con el rol y el aal del titular:
 *  - cada consulta de EXPORT_SPECS es ejecutable por `authenticated` (columnas con GRANT, sin `*` sobre tablas con permisos por columna);
 *  - un administrador, que por RLS puede leer a todos, exporta solo lo suyo;
 *  - sin segundo factor (aal1) con factor verificado no sale nada (RLS restrictiva) y la exportación falla en lugar de entregar un ZIP vacío;
 *  - toda tabla con titular está en la lista o excluida con su motivo (si se añade una tabla nueva, esta prueba obliga a decidir).
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { exportEntries, type ExportSource, type ExportSubject, type Row } from "@/server/privacy/export";
import { EXPORT_EXCLUDED, EXPORT_SPECS } from "@/server/privacy/export-spec";
import { zipStream } from "@/server/privacy/zip";
import { seedUserData } from "./helpers/seed-user";
import { collect, readZip } from "./helpers/zip-read";

const root = path.resolve(import.meta.dirname, "../..");
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const S = "dddddddd-dddd-dddd-dddd-dddddddddddd"; // administrador con segundo factor
const M = "cccccccc-cccc-cccc-cccc-cccccccccccc"; // con factor verificado
let db: PGlite;

async function as<T>(userId: string, aal: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, aal, role: "authenticated" })]);
    await tx.query("set local role authenticated");
    // Las columnas `date` se leen como texto aaaa-mm-dd, como las devuelve la API REST de Supabase.
    return (await tx.query<T>(sql, params, { parsers: { 1082: (v: string) => v } })).rows;
  });
}

/** Fuente que lee con el rol del titular, como el cliente de sesión real. */
function pgSource(userId: string, aal = "aal2"): ExportSource {
  return {
    async select(table, columns, filter, order) {
      const rows = await as<Row>(userId, aal, `select ${columns} from public.${table} where ${filter.column}::text = any($1::text[]) order by ${order}`, [filter.values]);
      return { rows, truncated: false };
    },
    async download() {
      return new Uint8Array([1, 2, 3]);
    },
  };
}

const subject = (userId: string): ExportSubject => ({ userId, email: userId + "@example.test", createdAt: null, lastSignInAt: null, providers: ["email"], mfaEnabled: false });
async function exportOf(src: ExportSource, userId: string) {
  const files = readZip(await collect(zipStream(exportEntries(src, subject(userId), new Date("2026-12-02T10:00:00Z")))));
  const json = (n: string) => JSON.parse(new TextDecoder().decode(files.get(n))) as Row[];
  return { files, json, text: [...files.entries()].filter(([n]) => !n.startsWith("documentos/")).map(([, d]) => new TextDecoder().decode(d)).join("\n") };
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [A, B, S, M]) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, id + "@example.test"]);
  await db.query("insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Admin')", [S]);
  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [M]);
  await seedUserData(db, A, "12345678Z");
  await seedUserData(db, B, "87654321X");
  await seedUserData(db, S, "11111111H");
  await seedUserData(db, M, "22222222J");
}, 90_000);

describe("la exportación contra el esquema real", () => {
  it("todas las secciones se leen con los permisos del titular y traen datos", async () => {
    const { json } = await exportOf(pgSource(A), A);
    for (const s of EXPORT_SPECS) expect(json(`datos/${s.section}.json`).length, s.section).toBeGreaterThan(0);
    expect(json("datos/facturas.json")).toHaveLength(5);
    expect(json("datos/correcciones_facturas.json").length).toBeGreaterThan(0);
    expect(json("datos/suscripcion.json")[0]).toMatchObject({ stripe_customer_id: "cus_aaaa" });
  });

  it("no incluye secretos ni datos de otros titulares", async () => {
    const { text } = await exportOf(pgSource(A), A);
    for (const s of ["key_hash", "nota interna", "cus_bbbb", "sub_bbbb", "cs_bbbb", B, "87654321X", "11111111H", "lease_token", "stripe_checkout_session_id", "stripe_payment_intent_id", "key_enc", "cert_enc", "Y2lmcmFkby1jbGF2ZQ"]) expect(text, s).not.toContain(s);
  });

  it("un administrador puede leer todo por RLS, pero exporta solo lo suyo", async () => {
    // Prueba de que el riesgo existe: sin filtro, el administrador ve las facturas de todos.
    expect((await as<{ n: number }>(S, "aal2", "select count(*)::int n from public.invoices"))[0].n).toBeGreaterThan(5);
    const { json, text } = await exportOf(pgSource(S), S);
    expect(json("datos/facturas.json")).toHaveLength(5);
    expect(new Set(json("datos/facturas.json").map((r) => r.owner_id))).toEqual(new Set([S]));
    expect(json("datos/perfil.json").map((r) => r.id)).toEqual([S]);
    expect(json("datos/encargos.json").map((r) => r.client_id)).toEqual([S]);
    for (const s of [A, B, "12345678Z", "87654321X", "cus_aaaa", "cus_bbbb"]) expect(text, s).not.toContain(s);
  });

  it("con segundo factor verificado y sesión aal1 la base no devuelve nada y la exportación falla (no entrega un ZIP vacío)", async () => {
    await expect(exportOf(pgSource(M, "aal1"), M)).rejects.toThrow();
    const { json } = await exportOf(pgSource(M, "aal2"), M);
    expect(json("datos/facturas.json")).toHaveLength(5);
  });
});

describe("cobertura del esquema", () => {
  it("toda tabla con titular está en la exportación o excluida con su motivo", async () => {
    const rows = (await db.query<{ t: string }>(`
      select distinct c.table_name t
        from information_schema.columns c
        join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
       where c.table_schema = 'public' and c.column_name in ('owner_id', 'user_id', 'client_id')
      union
      select conrelid::regclass::text from pg_constraint
       where contype = 'f' and confrelid in ('public.profiles'::regclass, 'auth.users'::regclass) and connamespace = 'public'::regnamespace
    `)).rows.map((r) => r.t.replace(/^public\./, ""));
    const covered = new Set([...EXPORT_SPECS.map((s) => s.table), ...Object.keys(EXPORT_EXCLUDED)]);
    // Las tablas de conservación y de seguimiento del borrado no son datos de la cuenta viva.
    const own = rows.filter((t) => !["retained_invoices", "retained_billing", "account_erasures"].includes(t));
    expect(own.filter((t) => !covered.has(t)).sort()).toEqual([]);
    for (const [t, why] of Object.entries(EXPORT_EXCLUDED)) expect(why.length, t).toBeGreaterThan(10);
  });

  it("las tablas de la lista existen y sus columnas también", async () => {
    for (const s of EXPORT_SPECS) {
      const cols = s.columns === "*" ? "*" : s.columns;
      await expect(db.query(`select ${cols} from public.${s.table} limit 0`), s.section).resolves.toBeDefined();
    }
  });
});
