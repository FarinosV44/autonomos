/**
 * Migraciones 20261201000900 (perfil de «tu año fiscal») y 20261201001000 («Consultas» del backoffice) sobre PGlite.
 * Lo esencial: ni un cliente, ni un admin con MFA desde el navegador, ni un anónimo ejecutan las funciones de /admin;
 * la respuesta del admin queda como mensaje con correo pendiente; el cliente no puede falsear el estado del correo;
 * las columnas nuevas del perfil respetan RLS de titular y el segundo factor.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "11111111-1111-1111-1111-111111111111"; // cliente
const B = "22222222-2222-2222-2222-222222222222"; // otro cliente
const ADMIN = "44444444-4444-4444-4444-444444444444";
const SUPPORT = "55555555-5555-5555-5555-555555555555"; // personal sin rol admin
const MFA = "66666666-6666-6666-6666-666666666666"; // cliente con factor verificado

let db: PGlite;
let caseId: string;

async function as<T>(userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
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

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  for (const [id, email] of [[A, "ana@example.test"], [B, "berta@example.test"], [ADMIN, "admin@example.test"], [SUPPORT, "soporte@example.test"], [MFA, "mfa@example.test"]]) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, email]);
  }
  await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [MFA]);
  await db.query(`update public.profiles set full_name = 'Ana Pérez' where id = $1`, [A]);
  await db.query(`insert into public.staff (user_id, role, display_name) values ($1, 'admin', 'Admin'), ($2, 'support', 'Soporte')`, [ADMIN, SUPPORT]);
  // El cliente abre la consulta con la función real (security invoker, RLS y límite diario).
  caseId = (await as<{ open_client_case: string }>(A, "aal1", `select public.open_client_case('asistente-fiscal', 'Consulta desde el asistente fiscal', 'No me cuadra el IVA del 2T')`))[0].open_client_case;
}, 60_000);

describe("funciones de /admin para consultas: solo service_role", () => {
  const calls = [
    `select * from public.admin_list_cases()`,
    `select public.admin_case_detail('00000000-0000-0000-0000-000000000000')`,
    `select public.admin_reply_case('00000000-0000-0000-0000-000000000000', '${ADMIN}', 'hola')`,
    `select public.admin_mark_message_emailed('00000000-0000-0000-0000-000000000000')`,
  ];
  it("ni anónimos, ni clientes, ni un admin con MFA desde el navegador pueden ejecutarlas", async () => {
    for (const who of [null, A, ADMIN] as const) for (const sql of calls) await expect(as(who, "aal2", sql)).rejects.toThrow(/permission denied/);
  });
  it("service_role sí", async () => {
    const rows = await asService<{ id: string }>(`select * from public.admin_list_cases()`);
    expect(rows.map((r) => r.id)).toContain(caseId);
  });
});

describe("listado y ficha", () => {
  it("el listado muestra quién abrió el caso, que espera respuesta y que no hay correo pendiente", async () => {
    const [row] = await asService<{ id: string; client_email: string; client_name: string; awaiting_reply: boolean; email_pending: boolean; messages: string; status: string; service_id: string }>(
      `select * from public.admin_list_cases(p_search => 'ana@example')`,
    );
    expect(row).toMatchObject({ id: caseId, client_email: "ana@example.test", client_name: "Ana Pérez", awaiting_reply: true, email_pending: false, status: "requested", service_id: "asistente-fiscal" });
    expect(Number(row.messages)).toBe(1);
  });
  it("filtra por estado y valida el estado", async () => {
    expect(await asService(`select * from public.admin_list_cases(p_status => 'closed')`)).toEqual([]);
    await expect(asService(`select * from public.admin_list_cases(p_status => 'raro')`)).rejects.toThrow(/estado/);
  });
  it("la ficha trae los mensajes del cliente sin marcarlos como del personal", async () => {
    const [{ admin_case_detail: d }] = await asService<{ admin_case_detail: { messages: { from_staff: boolean; body: string; email_status: string }[]; client_email: string } }>(`select public.admin_case_detail($1)`, [caseId]);
    expect(d.client_email).toBe("ana@example.test");
    expect(d.messages).toHaveLength(1);
    expect(d.messages[0]).toMatchObject({ from_staff: false, email_status: "not_applicable" });
  });
});

describe("respuesta del admin", () => {
  it("solo la puede registrar un admin activo", async () => {
    await expect(asService(`select public.admin_reply_case($1, $2, 'hola')`, [caseId, SUPPORT])).rejects.toThrow(/permission denied/);
    await expect(asService(`select public.admin_reply_case($1, $2, 'hola')`, [caseId, A])).rejects.toThrow(/permission denied/);
  });
  it("valida mensaje y estado", async () => {
    await expect(asService(`select public.admin_reply_case($1, $2, '   ')`, [caseId, ADMIN])).rejects.toThrow(/mensaje/);
    await expect(asService(`select public.admin_reply_case($1, $2, $3)`, [caseId, ADMIN, "x".repeat(10001)])).rejects.toThrow(/mensaje/);
    await expect(asService(`select public.admin_reply_case($1, $2, 'ok', 'requested')`, [caseId, ADMIN])).rejects.toThrow(/estado/);
  });
  it("guarda un case_message con correo pendiente y pasa el caso a «esperando al cliente»", async () => {
    const [{ admin_reply_case: msg }] = await asService<{ admin_reply_case: string }>(`select public.admin_reply_case($1, $2, '  Revisa la factura 14  ', null, 'admin@example.test')`, [caseId, ADMIN]);
    // La auditoría va en la misma transacción: solo metadatos (nº de caracteres y estado), nunca el texto.
    const audit = (await db.query<{ action: string; admin_email: string; target_id: string; path: string; meta: Record<string, unknown> }>(`select action, admin_email, target_id, path, meta from public.admin_audit_log where action = 'case.reply'`)).rows;
    expect(audit).toEqual([{ action: "case.reply", admin_email: "admin@example.test", target_id: caseId, path: `/admin/consultas/${caseId}/`, meta: { chars: 20, status: "waiting_client" } }]);
    expect(JSON.stringify(audit)).not.toContain("factura 14");
    const [m] = await db.query<{ body: string; author_id: string; email_status: string; emailed_at: string | null }>(`select body, author_id, email_status, emailed_at from public.case_messages where id = $1`, [msg]).then((r) => r.rows);
    expect(m).toEqual({ body: "Revisa la factura 14", author_id: ADMIN, email_status: "pending", emailed_at: null });
    const [c] = (await db.query<{ status: string }>(`select status from public.cases where id = $1`, [caseId])).rows;
    expect(c.status).toBe("waiting_client");
    const [row] = await asService<{ awaiting_reply: boolean; email_pending: boolean }>(`select * from public.admin_list_cases(p_search => $1)`, [caseId]);
    expect(row).toMatchObject({ awaiting_reply: false, email_pending: true });
  });
  it("el cliente ve la respuesta en su área privada y otro cliente no", async () => {
    expect((await as<{ body: string }>(A, "aal1", `select body from public.case_messages where case_id = $1 order by created_at`, [caseId])).map((r) => r.body)).toContain("Revisa la factura 14");
    expect(await as(B, "aal1", `select 1 from public.case_messages where case_id = $1`, [caseId])).toEqual([]);
  });
  it("el cliente no puede falsear el estado del correo ni editar mensajes", async () => {
    await expect(as(A, "aal1", `insert into public.case_messages (case_id, author_id, body, email_status) values ($1, $2, 'x', 'sent')`, [caseId, A])).rejects.toThrow();
    await expect(as(A, "aal1", `update public.case_messages set email_status = 'sent' where case_id = $1`, [caseId])).rejects.toThrow();
  });
  it("marcar como enviado solo afecta a un mensaje pendiente (una vez)", async () => {
    const [{ id }] = (await db.query<{ id: string }>(`select id from public.case_messages where case_id = $1 and email_status = 'pending'`, [caseId])).rows;
    expect((await asService<{ admin_mark_message_emailed: boolean }>(`select public.admin_mark_message_emailed($1)`, [id]))[0].admin_mark_message_emailed).toBe(true);
    expect((await asService<{ admin_mark_message_emailed: boolean }>(`select public.admin_mark_message_emailed($1)`, [id]))[0].admin_mark_message_emailed).toBe(false);
    const [m] = (await db.query<{ email_status: string; emailed_at: string | null }>(`select email_status, emailed_at from public.case_messages where id = $1`, [id])).rows;
    expect(m.email_status).toBe("sent");
    expect(m.emailed_at).not.toBeNull();
  });
  it("un caso cerrado no admite respuesta", async () => {
    await asService(`select public.admin_reply_case($1, $2, 'cerramos', 'closed')`, [caseId, ADMIN]);
    await expect(asService(`select public.admin_reply_case($1, $2, 'otra')`, [caseId, ADMIN])).rejects.toThrow(/cerrado/);
  });
});

describe("backfill de perfiles anteriores (migración 20261201000900)", () => {
  it("módulos → estimation_mode = modulos; exento_130 → bills_companies = true; sin tocar irpf_regime", async () => {
    const block = fs.readFileSync(path.join(root, "supabase/migrations/20261201000900_year_profile.sql"), "utf8").split("-- BACKFILL")[1].split("-- FIN BACKFILL")[0].split("\n").slice(1).join("\n");
    await db.query(`update public.profiles set irpf_regime = 'modulos', estimation_mode = 'directa_simplificada', bills_companies = false where id = $1`, [B]);
    await db.query(`update public.profiles set irpf_regime = 'exento_130', estimation_mode = 'directa_simplificada', bills_companies = false where id = $1`, [SUPPORT]);
    await db.exec(block);
    const rows = (await db.query<{ id: string; irpf_regime: string; estimation_mode: string; bills_companies: boolean }>(`select id, irpf_regime, estimation_mode, bills_companies from public.profiles where id in ($1, $2) order by id`, [B, SUPPORT])).rows;
    expect(rows).toEqual([
      { id: B, irpf_regime: "modulos", estimation_mode: "modulos", bills_companies: false },
      { id: SUPPORT, irpf_regime: "exento_130", estimation_mode: "directa_simplificada", bills_companies: true },
    ]);
  });
});

describe("columnas nuevas del perfil", () => {
  it("el titular las actualiza y otro cliente no", async () => {
    await as(A, "aal1", `update public.profiles set bills_companies = true, estimation_mode = 'modulos', expected_net_monthly = 1500.5 where id = $1`, [A]);
    const [p] = (await db.query<{ bills_companies: boolean; estimation_mode: string; expected_net_monthly: string }>(`select bills_companies, estimation_mode, expected_net_monthly from public.profiles where id = $1`, [A])).rows;
    expect(p).toEqual({ bills_companies: true, estimation_mode: "modulos", expected_net_monthly: "1500.50" });
    expect(await as(B, "aal1", `update public.profiles set bills_companies = false where id = $1 returning id`, [A])).toEqual([]);
  });
  it("valores no válidos se rechazan", async () => {
    await expect(as(A, "aal1", `update public.profiles set estimation_mode = 'otra' where id = $1`, [A])).rejects.toThrow();
    await expect(as(A, "aal1", `update public.profiles set expected_net_monthly = -1 where id = $1`, [A])).rejects.toThrow();
  });
  it("con factor verificado y sesión aal1 no se escriben (mfa_required)", async () => {
    expect(await as(MFA, "aal1", `update public.profiles set bills_companies = true where id = $1 returning id`, [MFA])).toEqual([]);
    expect(await as(MFA, "aal2", `update public.profiles set bills_companies = true where id = $1 returning id`, [MFA])).toHaveLength(1);
  });
});

describe("tax_filings (modo trimestre, migración 20261201001100)", () => {
  const row = `insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at, receipt_csv)
               values ($1, $2, 2026, '1T', 'filed', '{}'::jsonb, 'x', now(), now(), 'ABCD1234EFGH5678')`;
  it("admite el 131 y rechaza modelos desconocidos", async () => {
    await asService(row, [A, "131"]);
    await expect(asService(row, [A, "999"])).rejects.toThrow();
  });
  it("el cliente no puede crear una presentación «presentada» por su cuenta; sí ve la suya y no la de otro", async () => {
    await expect(as(A, "aal1", row, [A, "303"])).rejects.toThrow();
    expect((await as(A, "aal1", `select model from public.tax_filings`)).length).toBe(1);
    expect(await as(B, "aal1", `select model from public.tax_filings`)).toEqual([]);
  });
  it("no puede haber «presentada» sin CSV ni dos veces el mismo periodo", async () => {
    await expect(asService(`insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at) values ($1, '130', 2026, '1T', 'filed', '{}'::jsonb, 'x', now(), now())`, [A])).rejects.toThrow();
    await expect(asService(row, [A, "131"])).rejects.toThrow();
  });
});
