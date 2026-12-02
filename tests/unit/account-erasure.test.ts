/**
 * Proceso de borrado de cuenta (#34): orden de pasos, reanudación tras un fallo en cualquier paso, nada «a medias sin aviso» y
 * rechazo de cuentas de equipo y con encargos abiertos. Dos capas:
 *  1. puertos simulados (Stripe, Storage, Auth) sobre PGlite con TODAS las migraciones: el proceso real, de principio a fin;
 *  2. reautenticación y frase de confirmación (lógica pura).
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import type { User } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { cancelErasure, ERASURE_MESSAGES, runErasure, type ErasurePorts } from "@/server/privacy/erase";
import { DELETE_PHRASE, loginIsRecent, phraseMatches, reauthMethod, verifyReauth, type ReauthDeps } from "@/server/privacy/reauth";
import { seedUserData } from "./helpers/seed-user";

const root = path.resolve(import.meta.dirname, "../..");
const U1 = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const U2 = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const U3 = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const U4 = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"; // encargo abierto
const U5 = "55555555-5555-4555-8555-555555555555"; // se abre un encargo a mitad del proceso, antes de bloquear
const U6 = "66666666-6666-4666-8666-666666666666"; // ya bloqueada cuando se abre un encargo
const U7 = "77777777-7777-4777-8777-777777777777"; // anula la solicitud
const U8 = "88888888-8888-4888-8888-888888888888"; // no se puede anular (ya bloqueada)
const STAFF = "dddddddd-dddd-dddd-dddd-dddddddddddd";
let db: PGlite;

async function service<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    await tx.query("set local role service_role");
    return (await tx.query<T>(sql, params)).rows;
  });
}

interface World {
  calls: string[];
  fail: Set<string>;
  authUsers: Set<string>;
  files: Map<string, string[]>;
  banned: Set<string>;
  stripeSub: Map<string, string>;
  canceled: Set<string>;
}
const newWorld = (): World => ({ calls: [], fail: new Set(), authUsers: new Set([U1, U2, U3, U4, U5, U6, U7, U8, STAFF]), files: new Map(), banned: new Set(), stripeSub: new Map(), canceled: new Set() });

/** Puertos que ejecutan las funciones SQL REALES y simulan Stripe, Storage y Auth, con fallos programables por paso. */
function ports(w: World, over: Partial<ErasurePorts> = {}): ErasurePorts {
  const maybeFail = (step: string) => {
    w.calls.push(step);
    if (w.fail.has(step)) throw new Error(step + " caído");
  };
  return {
    async rpc(name, args) {
      const argList = Object.values(args);
      const params = argList.map((_, i) => "$" + (i + 1)).join(", ");
      try {
        const rows = await service<Record<string, unknown>>(`select public.${name}(${params}) as r`, argList);
        return { data: rows[0]?.r ?? null, error: null };
      } catch (e) {
        return { data: null, error: { message: e instanceof Error ? e.message : "error" } };
      }
    },
    async stepOf(request) {
      return (await service<{ step: string }>("select step from public.account_erasures where id = $1", [request]))[0]?.step ?? null;
    },
    async stripeCustomerOf(userId) {
      return (await service<{ c: string | null }>("select stripe_customer_id c from public.subscriptions where user_id = $1", [userId]))[0]?.c ?? null;
    },
    stripeConfigured: () => !w.fail.has("stripe_config"),
    async closeCustomerBilling(customerId) {
      maybeFail("stripe");
      if (w.canceled.has(customerId)) return { canceled: 0, expired: 0 };
      w.canceled.add(customerId);
      return { canceled: 1, expired: 0 };
    },
    async markSubscriptionCanceled(userId) {
      await service("update public.subscriptions set status = 'canceled' where user_id = $1", [userId]);
    },
    async lockUser(userId) {
      maybeFail("lock");
      w.banned.add(userId);
    },
    async unlockUser(userId) {
      w.banned.delete(userId);
    },
    async removeStoredFiles(userId) {
      maybeFail("storage");
      w.files.delete(userId);
    },
    async deleteAuthUser(userId) {
      maybeFail("auth");
      w.authUsers.delete(userId);
      await db.query("delete from auth.users where id = $1", [userId]); // el propietario salta RLS, como la API de administración
    },
    log: () => undefined,
    ...over,
  };
}

const n = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: unknown }>(sql, params)).rows[0].n);
const state = async (user: string) => (await db.query<{ status: string; step: string; attempts: number; last_error: string | null }>("select status, step, attempts, last_error from public.account_erasures where user_id = $1", [user])).rows[0];

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const id of [U1, U2, U3, U4, U5, U6, U7, U8, STAFF]) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, id + "@example.test"]);
  await db.query("insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Admin')", [STAFF]);
  await seedUserData(db, U1, "12345678Z");
  await seedUserData(db, U2, "87654321X");
  await seedUserData(db, U3, "33333333P");
  await seedUserData(db, U5, "55555555K");
  await seedUserData(db, U6, "66666666Q");
  await seedUserData(db, U7, "77777777B");
  await seedUserData(db, U8, "88888888Y");
  await db.query("insert into public.cases (client_id, service_id, title, status) values ($1, 'declaracion', 'Renta', 'accepted')", [U4]);
}, 90_000);

describe("rechazos antes de tocar nada", () => {
  it("una cuenta de equipo no se borra", async () => {
    const r = await runErasure(ports(newWorld()), STAFF);
    expect(r).toMatchObject({ ok: false, code: "staff_account" });
    expect(await n("select count(*) n from public.staff where user_id = $1", [STAFF])).toBe(1);
  });
  it("con un encargo abierto no se empieza: ni Stripe, ni bloqueo, ni archivos", async () => {
    const w = newWorld();
    const r = await runErasure(ports(w), U4);
    expect(r).toMatchObject({ ok: false, code: "open_cases" });
    expect(w.calls).toEqual([]);
    expect(await n("select count(*) n from public.account_erasures where user_id = $1", [U4])).toBe(0);
    expect(ERASURE_MESSAGES.open_cases).toMatch(/encargo/);
  });
  it("un usuario sin perfil se rechaza", async () => {
    expect(await runErasure(ports(newWorld()), "99999999-9999-4999-8999-999999999999")).toMatchObject({ ok: false, code: "user_not_found" });
  });
});

describe("reanudación tras un fallo en cada paso", () => {
  const w = newWorld();
  w.stripeSub.set(U1, "sub_aaaa");

  it("si Stripe falla: la cuenta queda INTACTA y con acceso (ni bloqueo, ni archivos, ni datos) y el fallo consta", async () => {
    w.fail.add("stripe");
    const r = await runErasure(ports(w), U1);
    expect(r).toMatchObject({ ok: false, code: "stripe_failed" });
    expect(w.calls).toEqual(["stripe"]);
    expect(w.banned.size).toBe(0);
    expect(await n("select count(*) n from public.invoices where owner_id = $1", [U1])).toBe(5);
    expect(await state(U1)).toMatchObject({ status: "pending", step: "started", attempts: 1, last_error: "stripe_failed" });
  });

  it("sin cliente de Stripe configurado y con suscripción: se detiene con un código propio, sin borrar nada", async () => {
    w.fail.clear();
    w.fail.add("stripe_config");
    const r = await runErasure(ports(w), U1);
    expect(r).toMatchObject({ ok: false, code: "stripe_unavailable" });
    expect(await n("select count(*) n from public.profiles where id = $1", [U1])).toBe(1);
    expect((await state(U1)).last_error).toBe("stripe_unavailable");
  });

  it("si falla el borrado de archivos tras bloquear: la solicitud avanza hasta ahí y no se toca la base", async () => {
    w.fail.clear();
    w.fail.add("storage");
    w.calls.length = 0;
    const r = await runErasure(ports(w), U1);
    expect(r).toMatchObject({ ok: false, code: "storage_failed", step: "locked" });
    expect(w.calls).toEqual(["stripe", "lock", "storage"]);
    expect(w.banned.has(U1)).toBe(true);
    expect(await n("select count(*) n from public.invoices where owner_id = $1", [U1])).toBe(5);
    expect(await state(U1)).toMatchObject({ step: "locked", last_error: "storage_failed" });
  });

  it("al reanudar NO repite lo ya hecho (Stripe y bloqueo) y termina; lo conservado queda y los demás no cambian", async () => {
    w.fail.clear();
    w.calls.length = 0;
    const before = await n("select count(*) n from public.invoices where owner_id = $1", [U2]);
    const r = await runErasure(ports(w), U1);
    expect(r).toMatchObject({ ok: true });
    expect(w.calls).toEqual(["storage", "storage", "auth"]); // el segundo borrado de archivos va tras borrar los datos
    expect(w.authUsers.has(U1)).toBe(false);
    expect(await n("select count(*) n from public.profiles where id = $1", [U1])).toBe(0);
    expect(await n("select count(*) n from public.retained_invoices where former_owner_id = $1", [U1])).toBe(3);
    expect(await n("select count(*) n from public.retained_billing where former_owner_id = $1", [U1])).toBe(1);
    expect(await n("select count(*) n from public.invoices where owner_id = $1", [U2])).toBe(before);
    expect(await n("select count(*) n from public.account_erasures where user_id = $1", [U1])).toBe(0); // desvinculada del titular
    expect(await n("select count(*) n from public.account_erasures where status = 'completed' and attempts = 3")).toBe(1);
  });

  it("repetir el proceso sobre una cuenta ya borrada no hace nada (usuario no encontrado) y no duplica lo conservado", async () => {
    const r = await runErasure(ports(newWorld()), U1);
    expect(r).toMatchObject({ ok: false, code: "user_not_found" });
    expect(await n("select count(*) n from public.retained_invoices where former_owner_id = $1", [U1])).toBe(3);
  });
});

describe("fallos en pasos posteriores", () => {
  it("si falla el borrado del usuario de Auth tras borrar los datos: se reanuda solo ese paso y se cierra", async () => {
    const w = newWorld();
    await db.query("delete from public.subscriptions where user_id = $1", [U2]);
    w.fail.add("auth");
    const r1 = await runErasure(ports(w), U2);
    expect(r1).toMatchObject({ ok: false, code: "auth_delete_failed", step: "data_erased" });
    expect(await n("select count(*) n from public.profiles where id = $1", [U2])).toBe(0);
    expect(await n("select count(*) n from public.account_erasures where user_id = $1 and step = 'data_erased' and status = 'pending'", [U2])).toBe(1);
    w.fail.clear();
    w.calls.length = 0;
    const r2 = await resume(w);
    expect(r2).toMatchObject({ ok: true });
    expect(w.calls).toEqual(["storage", "auth"]); // los archivos se vuelven a barrer también al reanudar tras los datos
    // sin suscripción pero con compras de paquetes: estas siguen siendo datos de facturación y se conservan
    expect(await n("select count(*) n from public.retained_billing where former_owner_id = $1 and stripe_customer_id is null", [U2])).toBe(1);
    expect(await n("select count(*) n from public.retained_invoices where former_owner_id = $1", [U2])).toBe(3);

    async function resume(world: World) {
      // La solicitud pendiente se localiza por la función de reanudación (como el cron); el usuario sigue en Auth.
      const pending = await service<{ user_id: string }>("select * from public.erase_account_list_pending(0, 10)");
      expect(pending.map((p) => p.user_id)).toContain(U2);
      return runErasure(ports(world), U2);
    }
  });

  it("una cuenta sin facturas ni suscripción ni archivos se borra de una vez", async () => {
    const w = newWorld();
    for (const t of ["invoices", "subscriptions", "addon_purchases"]) await db.query(`delete from public.${t} where ${t === "invoices" ? "owner_id" : "user_id"} = $1`, [U3]);
    const r = await runErasure(ports(w), U3);
    expect(r).toMatchObject({ ok: true });
    expect(w.calls).toEqual(["lock", "storage", "storage", "auth"]); // sin cliente de Stripe no se llama a Stripe
    expect(await n("select count(*) n from public.retained_invoices where former_owner_id = $1", [U3])).toBe(0);
    expect(await n("select count(*) n from public.retained_billing where former_owner_id = $1", [U3])).toBe(0);
    expect(await n("select count(*) n from public.profiles where id = $1", [U3])).toBe(0);
  });
});

describe("la situación cambia mientras el proceso está a medias", () => {
  const pendingUsers = async () => (await service<{ user_id: string }>("select * from public.erase_account_list_pending(0, 50)")).map((r) => r.user_id);

  it("encargo abierto a mitad del proceso, antes de bloquear: no se toca Stripe, ni el bloqueo, ni los archivos; consta y el cron deja de reintentar", async () => {
    const w = newWorld();
    w.fail.add("stripe");
    expect(await runErasure(ports(w), U5)).toMatchObject({ ok: false, code: "stripe_failed" });
    // mientras tanto el personal presupuesta un encargo
    await db.query("insert into public.cases (client_id, service_id, title, status) values ($1, 'consulta', 'X', 'quoted')", [U5]);
    w.fail.clear();
    w.calls.length = 0;
    const r = await runErasure(ports(w), U5);
    expect(r).toMatchObject({ ok: false, code: "open_cases", step: "started" });
    expect(w.calls).toEqual([]); // ni Stripe, ni bloqueo, ni archivos
    expect(w.banned.size).toBe(0);
    expect(await n("select count(*) n from public.profiles where id = $1", [U5])).toBe(1);
    expect(await n("select count(*) n from public.invoices where owner_id = $1", [U5])).toBe(5);
    expect(await state(U5)).toMatchObject({ status: "pending", step: "started", attempts: 1, last_error: "open_cases" }); // no suma intento
    expect(await pendingUsers()).not.toContain(U5); // el cron no lo reintenta mientras haya encargo

    await db.query("update public.cases set status = 'closed' where client_id = $1", [U5]);
    expect(await pendingUsers()).toContain(U5); // cambia la situación: vuelve a la cola
    w.calls.length = 0;
    expect(await runErasure(ports(w), U5)).toMatchObject({ ok: true });
    expect(w.calls).toEqual(["stripe", "lock", "storage", "storage", "auth"]);
    expect(await n("select count(*) n from public.profiles where id = $1", [U5])).toBe(0);
  });

  it("con la cuenta ya bloqueada pero sin borrar archivos: un encargo nuevo detiene también el borrado de archivos y de datos", async () => {
    const w = newWorld();
    w.fail.add("storage");
    expect(await runErasure(ports(w), U6)).toMatchObject({ ok: false, code: "storage_failed", step: "locked" });
    await db.query("insert into public.cases (client_id, service_id, title, status) values ($1, 'consulta', 'X', 'in_progress')", [U6]);
    w.fail.clear();
    w.files.set(U6, ["a.jpg"]);
    w.calls.length = 0;
    expect(await runErasure(ports(w), U6)).toMatchObject({ ok: false, code: "open_cases", step: "locked" });
    expect(w.calls).toEqual([]);
    expect(w.files.get(U6)).toEqual(["a.jpg"]); // los archivos siguen
    expect(await n("select count(*) n from public.invoices where owner_id = $1", [U6])).toBe(5);
    expect((await state(U6)).last_error).toBe("open_cases");
    expect(await pendingUsers()).not.toContain(U6);
    await db.query("update public.cases set status = 'cancelled' where client_id = $1", [U6]);
    expect(await runErasure(ports(w), U6)).toMatchObject({ ok: true });
  });

  it("una cuenta que pasa a ser del equipo tampoco avanza ni se reintenta", async () => {
    const w = newWorld();
    const U9 = "99999999-9999-4999-8999-999999999999";
    await db.query("insert into auth.users (id, email) values ($1, 'u9@example.test')", [U9]);
    w.authUsers.add(U9);
    w.fail.add("stripe");
    await seedUserData(db, U9, "99999999R");
    expect(await runErasure(ports(w), U9)).toMatchObject({ ok: false, code: "stripe_failed" });
    await db.query("insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Nuevo')", [U9]);
    w.fail.clear();
    w.calls.length = 0;
    expect(await runErasure(ports(w), U9)).toMatchObject({ ok: false, code: "staff_account" });
    expect(w.calls).toEqual([]);
    expect(await pendingUsers()).not.toContain(U9);
  });

  it("el usuario puede anular su solicitud mientras no se ha bloqueado el acceso; después ya no", async () => {
    const w = newWorld();
    w.fail.add("stripe");
    expect(await runErasure(ports(w), U7)).toMatchObject({ ok: false, code: "stripe_failed" });
    w.banned.add(U7); // por si una reanudación llegó a bloquear justo antes: se desbloquea al anular
    expect(await cancelErasure(ports(w), U7)).toBe("canceled");
    expect(w.banned.has(U7)).toBe(false);
    expect(await n("select count(*) n from public.account_erasures where user_id = $1", [U7])).toBe(0);
    expect(await n("select count(*) n from public.audit_log where action = 'account.erasure_canceled' and client_id = $1", [U7])).toBe(1);
    expect(await cancelErasure(ports(w), U7)).toBe("none");
    expect(await n("select count(*) n from public.profiles where id = $1", [U7])).toBe(1); // la cuenta sigue intacta

    const w2 = newWorld();
    w2.fail.add("storage");
    expect(await runErasure(ports(w2), U8)).toMatchObject({ ok: false, code: "storage_failed", step: "locked" });
    expect(await cancelErasure(ports(w2), U8)).toBe("too_late");
    expect(w2.banned.has(U8)).toBe(true);
    expect(await state(U8)).toMatchObject({ status: "pending", step: "locked" });
    expect(await cancelErasure(ports(w2, { rpc: async () => ({ data: null, error: { message: "x" } }) }), U8)).toBe("failed");
  });

  it("los mensajes dicen lo que ocurre: tras el bloqueo el proceso termina solo y no se puede volver a entrar", () => {
    for (const code of ["storage_failed", "data_failed", "auth_delete_failed"] as const) {
      expect(ERASURE_MESSAGES[code], code).toMatch(/acceso ya está bloqueado/);
      expect(ERASURE_MESSAGES[code], code).toMatch(/sola en unos minutos/);
      expect(ERASURE_MESSAGES[code], code).not.toMatch(/volver a intentarlo/);
    }
    expect(ERASURE_MESSAGES.lock_failed).toMatch(/anularla/);
  });
});

describe("frase y reautenticación", () => {
  const NOW = new Date("2026-12-02T10:00:00Z");
  const sec = (iso: string) => Math.floor(Date.parse(iso) / 1000);
  /** amr del JWT de ESTA sesión: método primario a las 09:55 (hace 5 minutos) y, si se pide, el TOTP a las 09:56. */
  const amrAt = (primaryIso: string, extra: { method: string; iso: string }[] = [], primary = "password") => [
    ...extra.map((e) => ({ method: e.method, timestamp: sec(e.iso) })),
    { method: primary, timestamp: sec(primaryIso) },
  ];
  const FRESH = amrAt("2026-12-02T09:55:00Z", [{ method: "totp", iso: "2026-12-02T09:56:00Z" }]);
  const OLD_FACTOR = { id: "f_old", factor_type: "totp", status: "verified", created_at: "2026-11-01T08:00:00Z" };
  const NEW_FACTOR = { id: "f_new", factor_type: "totp", status: "verified", created_at: "2026-12-02T09:57:00Z" }; // activado DURANTE esta sesión
  const user = (over: Record<string, unknown> = {}) => ({ id: U1, email: "a@example.test", app_metadata: { providers: ["email"] }, factors: [], last_sign_in_at: null, ...over }) as unknown as User;
  const verified = (...factors: Record<string, unknown>[]) => ({ factors });
  const verifiedCalls: string[] = [];
  const deps = (factors: Record<string, unknown>[] = [OLD_FACTOR], over: Partial<ReauthDeps> = {}): ReauthDeps => ({
    mfa: {
      listFactors: async () => ({ data: { all: factors as never }, error: null }),
      challengeAndVerify: async ({ factorId, code }) => {
        verifiedCalls.push(factorId);
        return { error: code === "123456" ? null : { message: "Invalid TOTP code entered" } };
      },
    },
    checkPassword: async (_e, p) => (p === "buena" ? U1 : null),
    now: () => NOW,
    ...over,
  });

  it("la frase se escribe tal cual (sin importar mayúsculas ni espacios) y nada más sirve", () => {
    expect(DELETE_PHRASE).toBe("BORRAR MI CUENTA");
    for (const ok of ["BORRAR MI CUENTA", " borrar   mi cuenta ", "Borrar mi cuenta\n"]) expect(phraseMatches(ok), ok).toBe(true);
    for (const bad of ["", "borrar", "BORRAR MI CUENTA YA", null, undefined, 42, "BORRAR MI CUENTA".repeat(20)]) expect(phraseMatches(bad), String(bad)).toBe(false);
  });

  it("método según la cuenta: TOTP solo si el factor es ANTERIOR a esta sesión; si no, contraseña (correo) o inicio reciente (Google)", () => {
    expect(reauthMethod(user(verified(OLD_FACTOR)), FRESH)).toBe("totp");
    expect(reauthMethod(user(verified(NEW_FACTOR)), FRESH)).toBe("password"); // lo ha activado quien tiene la sesión
    expect(reauthMethod(user(verified(NEW_FACTOR, OLD_FACTOR)), FRESH)).toBe("totp");
    expect(reauthMethod(user({ factors: [{ factor_type: "totp", status: "unverified", created_at: OLD_FACTOR.created_at }] }), FRESH)).toBe("password");
    expect(reauthMethod(user({ app_metadata: { providers: ["google"] }, ...verified(NEW_FACTOR) }), FRESH)).toBe("recent_login");
    expect(reauthMethod(user({ app_metadata: { providers: ["google"] } }), FRESH)).toBe("recent_login");
  });

  it("sin amr verificable o sin fecha de creación del factor: no se confía en el TOTP (falla cerrado)", () => {
    for (const amr of [undefined, null, [], "x", [{ method: "totp", timestamp: sec("2026-12-02T09:56:00Z") }], [{ method: "password" }], [{ method: "password", timestamp: "ayer" }]]) {
      expect(reauthMethod(user(verified(OLD_FACTOR)), amr), JSON.stringify(amr)).toBe("password");
    }
    expect(reauthMethod(user(verified({ ...OLD_FACTOR, created_at: undefined })), FRESH)).toBe("password");
    expect(reauthMethod(user(verified({ ...OLD_FACTOR, created_at: "no es fecha" })), FRESH)).toBe("password");
  });

  it("con segundo factor anterior a la sesión: exige un código NUEVO y correcto, y solo del factor anterior", async () => {
    const u = user(verified(OLD_FACTOR, NEW_FACTOR));
    verifiedCalls.length = 0;
    expect((await verifyReauth(deps([NEW_FACTOR, OLD_FACTOR]), u, { code: "123 456" }, FRESH)).ok).toBe(true);
    expect(verifiedCalls).toEqual(["f_old"]);
    expect(await verifyReauth(deps(), u, { code: "000000" }, FRESH)).toMatchObject({ ok: false });
    expect(await verifyReauth(deps(), u, { code: "" }, FRESH)).toMatchObject({ ok: false });
    expect(await verifyReauth(deps(), u, {}, FRESH)).toMatchObject({ ok: false });
    expect(await verifyReauth(deps([], { mfa: { listFactors: async () => ({ data: null, error: { message: "x" } }), challengeAndVerify: async () => ({ error: null }) } }), u, { code: "123456" }, FRESH)).toMatchObject({ ok: false });
  });

  it("un TOTP activado en esta sesión NO vale: se exige la contraseña, y el código no se llega a verificar", async () => {
    const u = user(verified(NEW_FACTOR));
    verifiedCalls.length = 0;
    expect(await verifyReauth(deps([NEW_FACTOR]), u, { code: "123456" }, FRESH)).toMatchObject({ ok: false });
    expect(verifiedCalls).toEqual([]);
    expect((await verifyReauth(deps([NEW_FACTOR]), u, { password: "buena" }, FRESH)).ok).toBe(true);
    expect(await verifyReauth(deps([NEW_FACTOR]), u, { password: "mala" }, FRESH)).toMatchObject({ ok: false });
  });

  it("con contraseña: la comprueba ahora y debe ser la del propio usuario", async () => {
    expect((await verifyReauth(deps(), user(), { password: "buena" }, FRESH)).ok).toBe(true);
    expect(await verifyReauth(deps(), user(), { password: "mala" }, FRESH)).toMatchObject({ ok: false });
    expect(await verifyReauth(deps(), user(), { password: "" }, FRESH)).toMatchObject({ ok: false });
    expect(await verifyReauth(deps([], { checkPassword: async () => "otro-usuario" }), user(), { password: "buena" }, FRESH)).toMatchObject({ ok: false });
  });

  it("con Google: «reciente» se mide con el amr de ESTA sesión (no con last_sign_in_at) y un TOTP posterior no cuenta", async () => {
    const g = (over: Record<string, unknown> = {}) => user({ app_metadata: { providers: ["google"] }, last_sign_in_at: "2026-12-02T09:59:00Z", ...over });
    const oauth = (iso: string, extra: { method: string; iso: string }[] = []) => amrAt(iso, extra, "oauth");
    expect((await verifyReauth(deps(), g(), {}, oauth("2026-12-02T09:55:00Z"))).ok).toBe(true);
    // last_sign_in_at es reciente (otra sesión del mismo usuario) pero ESTA sesión es antigua
    expect(await verifyReauth(deps(), g(), {}, oauth("2026-12-02T09:30:00Z"))).toMatchObject({ ok: false });
    // sesión antigua a la que se ha añadido un TOTP hace un momento: el TOTP no refresca el inicio
    expect(await verifyReauth(deps(), g(verified(NEW_FACTOR)), {}, oauth("2026-12-02T09:30:00Z", [{ method: "totp", iso: "2026-12-02T09:58:00Z" }]))).toMatchObject({ ok: false });
    expect(await verifyReauth(deps(), g({ last_sign_in_at: null }), {}, undefined)).toMatchObject({ ok: false });
    expect(await verifyReauth(deps(), g(), {}, [{ method: "oauth" }])).toMatchObject({ ok: false });
    expect(loginIsRecent("no es una fecha", new Date())).toBe(false);
    expect(loginIsRecent("2026-12-02T11:00:00Z", new Date("2026-12-02T10:00:00Z"))).toBe(false); // «en el futuro»
    expect(loginIsRecent(Date.parse("2026-12-02T09:55:00Z"), NOW)).toBe(true);
  });
});
