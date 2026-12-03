/**
 * Migración 20261205000100 (solicitudes del servicio profesional) sobre PGlite: nadie desde el navegador lee ni escribe la
 * tabla ni ejecuta sus funciones (ni un admin con MFA); el alta aplica el límite por correo y el global; la purga respeta la
 * retención; el cambio de estado lo hace solo un admin activo y deja la fila de auditoría sin el enlace ni la nota.
 */
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "11111111-1111-1111-1111-111111111111";
const ADMIN = "44444444-4444-4444-4444-444444444444";
const SUPPORT = "55555555-5555-5555-5555-555555555555";

let db: PGlite;

async function as<T>(userId: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal: "aal2", role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "service_role" })]);
    await tx.query(`set local role service_role`);
    return (await tx.query<T>(sql, params)).rows;
  });
}

/** La clave es la huella del correo normalizado (la calcula el servidor); aquí basta con una cadena de 64 hex. */
const key = (email: string) => createHash("sha256").update(email.toLowerCase()).digest("hex");
const create = (email: string, perEmail = 3, k = key(email)) =>
  asService<{ id: string | null; outcome: string }>(
    `select * from public.advisory_request_create('completo', 'trimestrales', 'Ana Pérez', $1, $2, null, null, 'Quiero delegar mis trimestrales desde enero.', '2026-12-03', $3)`,
    [email, k, perEmail],
  );
const claimAck = (id: string, k: string, perKey = 1, global = 50) =>
  asService<{ ok: boolean }>(`select public.advisory_ack_claim($1, $2, $3, $4) as ok`, [id, k, perKey, global]).then((r) => r[0].ok);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const [id, email] of [[A, "ana@example.test"], [ADMIN, "admin@example.test"], [SUPPORT, "soporte@example.test"]]) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email]);
  }
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [ADMIN]);
  await db.query(`insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Admin'), ($2, 'support', 'Soporte')`, [ADMIN, SUPPORT]);
}, 60_000);

describe("acceso: solo service_role", () => {
  it("ni anónimos, ni clientes, ni un admin con MFA leen o escriben la tabla", async () => {
    for (const who of [null, A, ADMIN]) {
      await expect(as(who, `select * from public.advisory_requests`)).rejects.toThrow(/permission denied/);
      await expect(as(who, `insert into public.advisory_requests (tier, name, email, message, consent_version) values ('esencial', 'X Y', 'x@example.test', 'mensaje suficientemente largo', '2026-12-03')`)).rejects.toThrow(/permission denied/);
    }
  });
  it("ni anónimos, ni clientes, ni un admin con MFA ejecutan sus funciones", async () => {
    const calls = [
      `select * from public.advisory_request_create('completo', null, 'Ana', 'a@example.test', '${"a".repeat(64)}', null, null, 'mensaje suficientemente largo', '2026-12-03')`,
      `select public.advisory_ack_claim('00000000-0000-0000-0000-000000000000', '${"a".repeat(64)}')`,
      `select public.advisory_requests_purge()`,
      `select * from public.admin_list_advisory_requests()`,
      `select public.admin_advisory_request_detail('00000000-0000-0000-0000-000000000000')`,
      `select public.admin_update_advisory_request('00000000-0000-0000-0000-000000000000', '${ADMIN}', 'a@b.c', 'contactada', null, null)`,
    ];
    for (const who of [null, A, ADMIN]) for (const sql of calls) await expect(as(who, sql)).rejects.toThrow(/permission denied/);
  });
  it("service_role no puede insertar ni borrar directamente: solo con las funciones", async () => {
    await expect(asService(`insert into public.advisory_requests (tier, name, email, message, consent_version) values ('esencial', 'X Y', 'x@example.test', 'mensaje suficientemente largo', '2026-12-03')`)).rejects.toThrow(/permission denied/);
    await expect(asService(`delete from public.advisory_requests`)).rejects.toThrow(/permission denied/);
    await expect(asService(`update public.advisory_requests set status = 'activa'`)).rejects.toThrow(/permission denied/);
  });
});

describe("alta con límites", () => {
  it("crea la solicitud con estado «nueva» y el correo en minúsculas", async () => {
    const [r] = await create("Limite@Example.test");
    expect(r.outcome).toBe("created");
    const [row] = await asService<{ status: string; email: string; consent_version: string }>(`select status, email, consent_version from public.advisory_requests where id = $1`, [r.id]);
    expect(row).toEqual({ status: "nueva", email: "limite@example.test", consent_version: "2026-12-03" });
  });
  it("hasta 3 por correo en 24 h", async () => {
    await create("limite@example.test");
    await create("limite@example.test");
    const [r] = await create("limite@example.test");
    expect(r).toEqual({ id: null, outcome: "limited_email" });
  });
  it("el límite por correo usa la clave normalizada (alias y puntos de Gmail cuentan como el mismo correo)", async () => {
    const k = key("alias@gmail.com");
    await create("al.ias+1@gmail.com", 1, k);
    const [r] = await create("alias+2@gmail.com", 1, k);
    expect(r.outcome).toBe("limited_email");
  });
  it("sin tope global de guardado: muchas solicitudes de correos distintos se guardan", async () => {
    for (let i = 0; i < 12; i++) expect((await create(`masivo${i}@example.test`))[0].outcome).toBe("created");
  });
  it("cupo de acuses: 1 por correo y día y un tope global; si se supera, la solicitud sigue guardada", async () => {
    const [a] = await create("acuse@example.test");
    const [b] = await create("acuse@example.test");
    expect(await claimAck(a.id!, key("acuse@example.test"))).toBe(true);
    expect(await claimAck(a.id!, key("acuse@example.test"))).toBe(false); // ya reclamado
    expect(await claimAck(b.id!, key("acuse@example.test"))).toBe(false); // mismo correo en 24 h
    const [c] = await create("otro-acuse@example.test");
    expect(await claimAck(c.id!, key("otro-acuse@example.test"), 1, 1)).toBe(false); // tope global agotado
    const saved = await asService<{ n: number }>(`select count(*)::int as n from public.advisory_requests where id in ($1, $2, $3)`, [a.id, b.id, c.id]);
    expect(saved[0].n).toBe(3);
  });
  it("las restricciones de la tabla rechazan datos fuera de formato", async () => {
    await expect(asService(`select * from public.advisory_request_create('oro', null, 'Ana', 'z@example.test', '${"b".repeat(64)}', null, null, 'mensaje suficientemente largo', '2026-12-03')`)).rejects.toThrow(/check/);
    const k = "b".repeat(64);
    await expect(asService(`select * from public.advisory_request_create('esencial', null, 'Ana', 'z@example.test', '${k}', null, 'nif-malo', 'mensaje suficientemente largo', '2026-12-03')`)).rejects.toThrow(/check/);
    // Correo: misma regla que isValidAddress (sin comillas, comas ni dominios sin punto).
    for (const bad of ['ana"x@example.test', "ana,x@example.test", "ana@example", "ana@-x.test"]) {
      await expect(asService(`select * from public.advisory_request_create('esencial', null, 'Ana', $1, '${k}', null, null, 'mensaje suficientemente largo', '2026-12-03')`, [bad]), bad).rejects.toThrow(/check/);
    }
  });
});

describe("backoffice: listado, ficha y cambio de estado", () => {
  it("el listado y la ficha devuelven la solicitud", async () => {
    const rows = await asService<{ id: string; email: string; has_payment_link: boolean }>(`select * from public.admin_list_advisory_requests('nueva', 'limite')`);
    expect(rows.length).toBe(3);
    const [d] = await asService<{ d: { email: string; message: string } }>(`select public.admin_advisory_request_detail($1) as d`, [rows[0].id]);
    expect(d.d.email).toBe("limite@example.test");
  });
  it("un admin activo cambia estado y enlace de pago; la auditoría no guarda el enlace ni la nota", async () => {
    const [{ id }] = await asService<{ id: string }>(`select id from public.advisory_requests order by created_at limit 1`);
    const [ok] = await asService<{ ok: boolean }>(`select public.admin_update_advisory_request($1, $2, 'admin@example.test', 'encargo_enviado', 'https://buy.stripe.com/test_abc123', 'Llamada hecha') as ok`, [id, ADMIN]);
    expect(ok.ok).toBe(true);
    const [row] = await asService<{ status: string; payment_link: string; admin_note: string }>(`select status, payment_link, admin_note from public.advisory_requests where id = $1`, [id]);
    expect(row).toEqual({ status: "encargo_enviado", payment_link: "https://buy.stripe.com/test_abc123", admin_note: "Llamada hecha" });
    const [audit] = await asService<{ action: string; meta: Record<string, unknown> }>(`select action, meta from public.admin_audit_log where target_id = $1 order by id desc limit 1`, [id]);
    expect(audit.action).toBe("advisory.update");
    expect(audit.meta).toEqual({ from: "nueva", to: "encargo_enviado", payment_link: true, note_chars: 13 });
    expect(JSON.stringify(audit)).not.toContain("buy.stripe.com");
  });
  it("personal sin rol admin no puede cambiar el estado; un enlace que no es de Stripe se rechaza", async () => {
    const [{ id }] = await asService<{ id: string }>(`select id from public.advisory_requests order by created_at limit 1`);
    await expect(asService(`select public.admin_update_advisory_request($1, $2, 's@example.test', 'activa', null, null)`, [id, SUPPORT])).rejects.toThrow(/permission denied/);
    await expect(asService(`select public.admin_update_advisory_request($1, $2, 'a@example.test', 'activa', 'https://evil.example/pay', null)`, [id, ADMIN])).rejects.toThrow(/check/);
    await expect(asService(`select public.admin_update_advisory_request($1, $2, 'a@example.test', 'pagada', null, null)`, [id, ADMIN])).rejects.toThrow(/estado no válido/);
  });
});

describe("retención", () => {
  it("al pasar a descartada o cerrada se anota la fecha de cierre; al reabrir, se borra", async () => {
    const [a] = await create("cierre@example.test");
    await asService(`select public.admin_update_advisory_request($1, $2, 'a@example.test', 'descartada', null, null)`, [a.id, ADMIN]);
    const [x] = await asService<{ closed_at: string | null }>(`select closed_at from public.advisory_requests where id = $1`, [a.id]);
    expect(x.closed_at).not.toBeNull();
    await asService(`select public.admin_update_advisory_request($1, $2, 'a@example.test', 'contactada', null, null)`, [a.id, ADMIN]);
    const [y] = await asService<{ closed_at: string | null }>(`select closed_at from public.advisory_requests where id = $1`, [a.id]);
    expect(y.closed_at).toBeNull();
  });
  it("purga a los 12 meses del cierre (descartada o cerrada) y las abiertas sin movimiento en 12 meses; nunca las activas", async () => {
    const ids: Record<string, string> = {};
    for (const n of ["descartada", "cerrada", "activa", "nueva", "cerrada_reciente"]) ids[n] = (await create(`purga-${n}@example.test`))[0].id!;
    await db.query(`update public.advisory_requests set status = 'descartada', closed_at = now() - interval '13 months' where id = $1`, [ids.descartada]);
    await db.query(`update public.advisory_requests set status = 'cerrada', closed_at = now() - interval '13 months' where id = $1`, [ids.cerrada]);
    await db.query(`update public.advisory_requests set status = 'activa', updated_at = now() - interval '30 months' where id = $1`, [ids.activa]);
    await db.query(`update public.advisory_requests set updated_at = now() - interval '13 months' where id = $1`, [ids.nueva]);
    await db.query(`update public.advisory_requests set status = 'cerrada', closed_at = now() - interval '1 month', updated_at = now() - interval '13 months' where id = $1`, [ids.cerrada_reciente]);
    await asService(`select public.advisory_requests_purge()`);
    const left = await asService<{ id: string }>(`select id from public.advisory_requests where id = any($1::uuid[])`, [Object.values(ids)]);
    expect(left.map((r) => r.id).sort()).toEqual([ids.activa, ids.cerrada_reciente].sort());
  });
});
