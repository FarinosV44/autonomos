/**
 * Migración 20261201000500: RPC accept_privacy_policy y borrado de la aceptación cuando cambia quién controla la cuenta.
 * Sobre PGlite con el resto de migraciones.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { PRIVACY_POLICY_VERSION } from "@/content/site";

const root = path.resolve(import.meta.dirname, "../..");
const GOOGLE = "aaaaaaaa-0000-4000-8000-000000000001"; // alta con Google: perfil sin aceptación
const EMAIL = "aaaaaaaa-0000-4000-8000-000000000002"; // alta con correo: aceptó en el formulario
const OTHER = "aaaaaaaa-0000-4000-8000-000000000003";
const MFA = "aaaaaaaa-0000-4000-8000-000000000004"; // con factor verificado
let db: PGlite;

async function as<T>(userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const accepted = async (id: string) =>
  (await db.query<{ privacy_accepted_at: string | null; privacy_policy_version: string | null }>(`select privacy_accepted_at, privacy_policy_version from public.profiles where id = $1`, [id])).rows[0];
const user = (id: string, meta: object, confirmed: boolean) =>
  db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, ${confirmed ? "now()" : "null"})`, [id, `${id}@example.test`, JSON.stringify(meta)]);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  await user(GOOGLE, {}, true);
  await user(EMAIL, { privacy_accepted: true, privacy_policy_version: PRIVACY_POLICY_VERSION }, false);
  await user(OTHER, {}, true);
  await user(MFA, {}, true);
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [MFA]);
}, 60_000);

describe("accept_privacy_policy", () => {
  it("la versión vigente de la aplicación coincide con la que acepta la base de datos", async () => {
    // Si alguien sube PRIVACY_POLICY_VERSION sin migrar la función, esta prueba falla (y las altas se rechazarían).
    expect((await as<{ ok: boolean }>(OTHER, "aal1", `select public.accept_privacy_policy($1) as ok`, [PRIVACY_POLICY_VERSION]))[0].ok).toBe(true);
  });

  it("registra la aceptación del propio usuario con la hora del servidor y no toca a nadie más", async () => {
    expect((await accepted(GOOGLE)).privacy_accepted_at).toBeNull();
    expect((await as<{ ok: boolean }>(GOOGLE, "aal1", `select public.accept_privacy_policy($1) as ok`, [PRIVACY_POLICY_VERSION]))[0].ok).toBe(true);
    const a = await accepted(GOOGLE);
    expect(a.privacy_policy_version).toBe(PRIVACY_POLICY_VERSION);
    expect(Math.abs(Date.now() - new Date(a.privacy_accepted_at!).getTime())).toBeLessThan(60_000);
  });

  it("no pisa una aceptación anterior (devuelve false y conserva la fecha)", async () => {
    const before = await accepted(GOOGLE);
    expect((await as<{ ok: boolean }>(GOOGLE, "aal1", `select public.accept_privacy_policy($1) as ok`, [PRIVACY_POLICY_VERSION]))[0].ok).toBe(false);
    expect(await accepted(GOOGLE)).toEqual(before);
  });

  it("rechaza versiones distintas de la vigente, vacías o nulas", async () => {
    await db.query(`update public.profiles set privacy_accepted_at = null, privacy_policy_version = null where id = $1`, [OTHER]);
    for (const v of ["2020-01-01", "", "2026-11-30 ", null]) {
      expect((await as<{ ok: boolean }>(OTHER, "aal1", `select public.accept_privacy_policy($1) as ok`, [v]))[0].ok, String(v)).toBe(false);
    }
    expect((await accepted(OTHER)).privacy_accepted_at).toBeNull();
  });

  it("anon no puede llamarla", async () => {
    await expect(as(null, "aal1", `select public.accept_privacy_policy($1)`, [PRIVACY_POLICY_VERSION])).rejects.toThrow(/permission denied/i);
  });

  it("con segundo factor verificado, solo con sesión aal2", async () => {
    expect((await as<{ ok: boolean }>(MFA, "aal1", `select public.accept_privacy_policy($1) as ok`, [PRIVACY_POLICY_VERSION]))[0].ok).toBe(false);
    expect((await accepted(MFA)).privacy_accepted_at).toBeNull();
    expect((await as<{ ok: boolean }>(MFA, "aal2", `select public.accept_privacy_policy($1) as ok`, [PRIVACY_POLICY_VERSION]))[0].ok).toBe(true);
  });

  it("el cliente no puede escribir los campos de aceptación por otra vía", async () => {
    await expect(as(OTHER, "aal1", `update public.profiles set privacy_accepted_at = now() where id = $1`, [OTHER])).rejects.toThrow(/permission denied/i);
  });

  it("la función está fijada a un search_path y no es ejecutable por public", async () => {
    const r = await db.query<{ cfg: string[] | null; secdef: boolean }>(`select proconfig as cfg, prosecdef as secdef from pg_proc where proname = 'accept_privacy_policy'`);
    expect(r.rows[0].secdef).toBe(true);
    expect(r.rows[0].cfg?.some((c) => c.startsWith("search_path="))).toBe(true);
  });
});

describe("la aceptación se borra si el metadato del alta se pierde (vinculación de identidad)", () => {
  const setAccepted = (id: string) => db.query(`update public.profiles set privacy_accepted_at = now(), privacy_policy_version = $2 where id = $1`, [id, PRIVACY_POLICY_VERSION]);

  it("alta con correo sin confirmar: al confirmarse con el metadato intacto, se conserva", async () => {
    const id = "aaaaaaaa-0000-4000-8000-000000000010";
    await user(id, { privacy_accepted: true, privacy_policy_version: PRIVACY_POLICY_VERSION }, false);
    expect((await accepted(id)).privacy_accepted_at).not.toBeNull();
    await db.query(`update auth.users set email_confirmed_at = now() where id = $1`, [id]);
    expect((await accepted(id)).privacy_accepted_at).not.toBeNull();
  });

  it("cuenta sin confirmar con aceptación a la que Google confirma el correo y reemplaza el metadato: se borra", async () => {
    const id = "aaaaaaaa-0000-4000-8000-000000000011";
    await user(id, { privacy_accepted: true, privacy_policy_version: PRIVACY_POLICY_VERSION }, false);
    await db.query(`update auth.users set email_confirmed_at = now(), raw_user_meta_data = '{"full_name":"Víctima"}' where id = $1`, [id]);
    expect(await accepted(id)).toEqual({ privacy_accepted_at: null, privacy_policy_version: null });
  });

  it("también si primero se confirma el correo con el metadato sin la marca (orden inverso)", async () => {
    const id = "aaaaaaaa-0000-4000-8000-000000000012";
    await user(id, { privacy_accepted: true }, false);
    await db.query(`update auth.users set raw_user_meta_data = '{"avatar_url":"x"}' where id = $1`, [id]);
    expect((await accepted(id)).privacy_accepted_at).toBeNull();
    await setAccepted(id);
    await db.query(`update auth.users set email_confirmed_at = now() where id = $1`, [id]);
    expect((await accepted(id)).privacy_accepted_at).toBeNull();
  });

  it("quien aceptó con la RPC (sin marca en el metadato) no pierde nada al actualizar el metadato o repetir la confirmación", async () => {
    const id = "aaaaaaaa-0000-4000-8000-000000000013";
    await user(id, {}, true);
    await setAccepted(id);
    await db.query(`update auth.users set raw_user_meta_data = '{"full_name":"Ana"}' where id = $1`, [id]);
    await db.query(`update auth.users set email_confirmed_at = now() where id = $1`, [id]);
    expect((await accepted(id)).privacy_accepted_at).not.toBeNull();
  });

  it("un cambio de metadato que conserva la marca no borra la aceptación", async () => {
    const id = "aaaaaaaa-0000-4000-8000-000000000014";
    await user(id, { privacy_accepted: true }, false);
    await db.query(`update auth.users set raw_user_meta_data = raw_user_meta_data || '{"full_name":"Ana"}' where id = $1`, [id]);
    expect((await accepted(id)).privacy_accepted_at).not.toBeNull();
  });
});
