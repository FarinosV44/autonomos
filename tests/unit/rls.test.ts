/**
 * Pruebas de aislamiento entre clientes (RLS) sobre las migraciones reales,
 * ejecutadas en PGlite (Postgres embebido) con una imitación mínima de Supabase.
 */
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const PRO = "33333333-3333-3333-3333-333333333333";
const ADMIN = "44444444-4444-4444-4444-444444444444";

let db: PGlite;

/** Ejecuta `fn` como usuario autenticado con el nivel de autenticación indicado. */
async function as<T>(userId: string | null, aal: "aal1" | "aal2", sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(userId ? { sub: userId, aal, role: "authenticated" } : { role: "anon" })]);
    await tx.query(`set local role ${userId ? "authenticated" : "anon"}`);
    const r = await tx.query<T>(sql, params);
    return r.rows;
  });
}

async function fails(userId: string, aal: "aal1" | "aal2", sql: string, params: unknown[] = []) {
  await expect(as(userId, aal, sql, params)).rejects.toThrow();
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(path.join(root, "tests/db/supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations")).sort()) {
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  }
  // Usuarios (el trigger crea los perfiles).
  for (const id of [A, B, PRO, ADMIN]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await db.query(`insert into public.staff (user_id, role, display_name) values ($1, 'professional', 'Profesional de prueba'), ($2, 'admin', 'Admin de prueba')`, [PRO, ADMIN]);
  const inv = `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status) values ($1, 'issued', $2, '2026-02-01', 100000, 21000, 121000, 'confirmed')`;
  await db.query(inv, [A, "A-1"]);
  await db.query(inv, [B, "B-1"]);
}, 60_000);

describe("RLS: aislamiento entre clientes", () => {
  it("el trigger crea el perfil al registrarse", async () => {
    const r = await db.query(`select count(*)::int as n from public.profiles`);
    expect((r.rows[0] as { n: number }).n).toBe(4);
  });

  it("cada cliente solo ve sus facturas", async () => {
    const a = await as<{ number: string }>(A, "aal1", `select number from public.invoices`);
    expect(a.map((r) => r.number)).toEqual(["A-1"]);
    const b = await as<{ number: string }>(B, "aal1", `select number from public.invoices`);
    expect(b.map((r) => r.number)).toEqual(["B-1"]);
  });

  it("un anónimo no ve nada", async () => {
    await expect(as(null, "aal1", `select * from public.invoices`)).rejects.toThrow(); // sin GRANT a anon
  });

  it("no se puede insertar una factura a nombre de otro (IDOR)", async () => {
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents) values ($1, 'issued', '2026-01-01', 1, 1)`, [B]);
  });

  it("no se puede modificar la factura de otro: 0 filas afectadas", async () => {
    await as(A, "aal1", `update public.invoices set concept = 'hack' where number = 'B-1'`);
    const r = await db.query<{ concept: string | null }>(`select concept from public.invoices where number = 'B-1'`);
    expect(r.rows[0].concept).toBeNull();
  });

  it("detecta facturas duplicadas", async () => {
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents) values ($1, 'issued', 'A-1', '2026-02-01', 100000, 21000, 121000)`, [A]);
  });

  it("rechaza totales inconsistentes", async () => {
    await fails(A, "aal1", `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents) values ($1, 'issued', 'A-2', '2026-02-02', 100000, 21000, 999)`, [A]);
  });
});

describe("RLS: declaraciones", () => {
  it("el cliente crea borradores pero no puede marcarlos como presentados", async () => {
    await as(A, "aal1", `insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version) values ($1, '303', 2026, '1T', 'draft', '{}', '2026@2026.1.0')`, [A]);
    await fails(A, "aal1", `update public.tax_filings set status = 'filed', filed_at = now(), receipt_csv = 'X' where owner_id = $1`, [A]);
  });

  it("nunca 'presentada' sin justificante, ni siquiera con service_role", async () => {
    await expect(db.query(`update public.tax_filings set status = 'filed', authorized_at = now(), filed_at = now() where owner_id = $1`, [A])).rejects.toThrow(/filed_requires_receipt/);
  });
});

describe("RLS: profesionales", () => {
  it("sin expediente asignado no ve al cliente, aunque tenga MFA", async () => {
    expect(await as(PRO, "aal2", `select number from public.invoices`)).toEqual([]);
  });

  it("con expediente asignado y MFA ve solo a ese cliente", async () => {
    await db.query(`insert into public.cases (client_id, service_id, title, status, assigned_to) values ($1, 'trimestrales', 'Trimestre 1', 'in_progress', $2)`, [A, PRO]);
    const r = await as<{ number: string }>(PRO, "aal2", `select number from public.invoices`);
    expect(r.map((x) => x.number)).toEqual(["A-1"]);
  });

  it("sin MFA (aal1) no ve nada aunque tenga expediente", async () => {
    expect(await as(PRO, "aal1", `select number from public.invoices`)).toEqual([]);
  });

  it("no puede modificar datos del cliente", async () => {
    await as(PRO, "aal2", `update public.invoices set concept = 'cambio' where number = 'A-1'`);
    const r = await db.query<{ concept: string | null }>(`select concept from public.invoices where number = 'A-1'`);
    expect(r.rows[0].concept).toBeNull();
  });

  it("al cerrar el expediente pierde el acceso", async () => {
    await db.query(`update public.cases set status = 'closed' where client_id = $1`, [A]);
    expect(await as(PRO, "aal2", `select number from public.invoices`)).toEqual([]);
  });
});

describe("RLS: tablas internas", () => {
  it("los clientes no leen el registro de webhooks de Stripe", async () => {
    await fails(A, "aal1", `select * from public.stripe_webhook_events`);
  });

  it("los clientes no pueden darse un plan de pago", async () => {
    await fails(A, "aal1", `insert into public.subscriptions (user_id, plan) values ($1, 'pro')`, [A]);
  });

  it("claim_stripe_event es idempotente", async () => {
    const claim = () => db.query<{ r: string }>(`select public.claim_stripe_event('evt_1', 'x', now(), null, null) as r`);
    expect((await claim()).rows[0].r).toBe("process");
    expect((await claim()).rows[0].r).toBe("in_progress");
    await db.query(`update public.stripe_webhook_events set status = 'processed' where event_id = 'evt_1'`);
    expect((await claim()).rows[0].r).toBe("already_processed");
  });

  it("el admin sin MFA no ve el personal ajeno", async () => {
    const r = await as<{ user_id: string }>(ADMIN, "aal1", `select user_id from public.staff`);
    expect(r.map((x) => x.user_id)).toEqual([ADMIN]);
    const r2 = await as<{ user_id: string }>(ADMIN, "aal2", `select user_id from public.staff`);
    expect(r2.length).toBe(2);
  });
});

describe("Storage: documentos privados", () => {
  it("el cliente no sube nada al bucket (lo hace el servidor tras comprobar el archivo) y solo lee lo propio", async () => {
    await fails(A, "aal1", `insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${A}/propio.pdf`]);
    await db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${A}/factura.pdf`]);
    await fails(A, "aal1", `insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${B}/intruso.pdf`]);
    await db.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [`${B}/b.pdf`]);
    const r = await as<{ name: string }>(A, "aal1", `select name from storage.objects`);
    expect(r.map((x) => x.name)).toEqual([`${A}/factura.pdf`]);
  });
});

// ---------------------------------------------------------------------------
// Endurecimiento (auditoría de seguridad): cada bloque reproduce un hallazgo.
// Usa sus propios usuarios para no depender del orden de las pruebas anteriores.
// ---------------------------------------------------------------------------
const C = "55555555-5555-5555-5555-555555555555";
const PRO2 = "66666666-6666-6666-6666-666666666666";

/** Ejecuta como service_role (el servidor), igual que PostgREST con la clave de servicio. */
async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "service_role" })]);
    await tx.query(`set local role service_role`);
    return (await tx.query<T>(sql, params)).rows;
  });
}

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

describe("Endurecimiento", () => {
  let caseId: string;
  let bDoc: string;
  let bInv: string;

  beforeAll(async () => {
    await db.query(`insert into auth.users (id, email) values ($1, 'c@example.test'), ($2, 'pro2@example.test')`, [C, PRO2]);
    await db.query(`insert into public.staff (user_id, role, display_name) values ($1, 'professional', 'Profesional 2')`, [PRO2]);
    caseId = (await one<{ id: string }>(`insert into public.cases (client_id, service_id, title, status, assigned_to) values ($1, 'renta', 'Renta', 'in_progress', $2) returning id`, [C, PRO2])).id;
    await db.query(`insert into public.case_messages (case_id, author_id, body) values ($1, $2, 'Hola')`, [caseId, C]);
    bDoc = (await one<{ id: string }>(`insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'b.pdf', 'application/pdf', 10, 'bb') returning id`, [B, `${B}/doc-b.pdf`])).id;
    bInv = (await one<{ id: string }>(`select id from public.invoices where number = 'B-1'`)).id;
    await db.query(`insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status) values ($1, 'issued', 'C-1', '2026-02-01', 100000, 21000, 121000, 'confirmed')`, [C]);
  });

  describe("1. personal asignado: activo, con MFA y expediente abierto", () => {
    it("con todo en regla ve el expediente y sus mensajes", async () => {
      expect((await as(PRO2, "aal2", `select id from public.cases`)).length).toBe(1);
      expect((await as(PRO2, "aal2", `select id from public.case_messages`)).length).toBe(1);
    });

    it("desactivado pierde expediente y mensajes y no puede escribir", async () => {
      await db.query(`update public.staff set active = false where user_id = $1`, [PRO2]);
      try {
        expect(await as(PRO2, "aal2", `select id from public.cases`)).toEqual([]);
        expect(await as(PRO2, "aal2", `select id from public.case_messages`)).toEqual([]);
        await fails(PRO2, "aal2", `insert into public.case_messages (case_id, author_id, body) values ($1, $2, 'Mándame tu certificado')`, [caseId, PRO2]);
      } finally {
        await db.query(`update public.staff set active = true where user_id = $1`, [PRO2]);
      }
    });

    it("con el expediente cerrado pierde expediente y mensajes", async () => {
      await db.query(`update public.cases set status = 'closed' where id = $1`, [caseId]);
      try {
        expect(await as(PRO2, "aal2", `select id from public.cases`)).toEqual([]);
        expect(await as(PRO2, "aal2", `select id from public.case_messages`)).toEqual([]);
        await fails(PRO2, "aal2", `insert into public.case_messages (case_id, author_id, body) values ($1, $2, 'x')`, [caseId, PRO2]);
        // El cliente sigue viendo su historial.
        expect((await as(C, "aal1", `select id from public.case_messages`)).length).toBe(1);
      } finally {
        await db.query(`update public.cases set status = 'in_progress' where id = $1`, [caseId]);
      }
    });
  });

  describe("2. facturas confirmadas inmutables y correcciones del servidor", () => {
    it("el titular no reescribe, no devuelve a borrador ni borra una factura confirmada", async () => {
      await fails(C, "aal1", `update public.invoices set base_cents = 1, vat_cents = 0, total_cents = 1 where number = 'C-1'`);
      await fails(C, "aal1", `update public.invoices set status = 'draft' where number = 'C-1'`);
      await as(C, "aal1", `delete from public.invoices where number = 'C-1'`);
      expect(await one(`select base_cents::int as b, status from public.invoices where number = 'C-1'`)).toEqual({ b: 100000, status: "confirmed" });
    });

    it("solo puede anularla (confirmada → anulada), sin tocar nada más, y la anulación es definitiva", async () => {
      await fails(C, "aal1", `update public.invoices set status = 'void', concept = 'otra cosa' where number = 'C-1'`);
      await as(C, "aal1", `update public.invoices set status = 'void' where number = 'C-1'`);
      await as(C, "aal1", `update public.invoices set status = 'confirmed' where number = 'C-1'`);
      expect((await one<{ status: string }>(`select status from public.invoices where number = 'C-1'`)).status).toBe("void");
    });

    it("los borradores se editan y cada cambio deja corrección con origen calculado por el servidor", async () => {
      await as(C, "aal1", `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, total_cents, status) values ($1, 'received', 'C-D1', '2026-03-01', 100, 100, 'draft')`, [C]);
      await as(C, "aal1", `update public.invoices set concept = 'Material', status = 'confirmed' where number = 'C-D1'`);
      const rows = (
        await db.query<{ field: string; source: string; changed_by: string }>(
          `select field, source, changed_by from public.invoice_corrections ic join public.invoices i on i.id = ic.invoice_id where i.number = 'C-D1' order by field`,
        )
      ).rows;
      expect(rows).toEqual([
        { field: "concept", source: "user", changed_by: C },
        { field: "status", source: "user", changed_by: C },
      ]);
    });

    it("el cliente no puede escribir correcciones a mano", async () => {
      await fails(C, "aal1", `insert into public.invoice_corrections (invoice_id, field, source, changed_by) select id, 'base_cents', 'professional', $1 from public.invoices where number = 'C-D1'`, [C]);
    });

    it("no se puede crear una factura ya anulada", async () => {
      await fails(C, "aal1", `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents, status) values ($1, 'issued', '2026-03-03', 1, 1, 'void')`, [C]);
    });
  });

  describe("3. claves de API y conexiones de IA: solo revocar", () => {
    beforeAll(async () => {
      await asService(`insert into public.api_keys (user_id, name, prefix, key_hash, revoked_at) values ($1, 'activa', 'cdr_test_c1', 'h', null), ($1, 'revocada', 'cdr_test_c2', 'h', now() - interval '1 day')`, [C]);
      await asService(`insert into public.ai_connections (user_id, client_id, client_name, scopes, revoked_at) values ($1, 'a', 'Activa', '{calculators:read}', null), ($1, 'r', 'Revocada', '{calculators:read}', now() - interval '1 day')`, [C]);
    });

    for (const t of ["api_keys", "ai_connections"] as const) {
      it(`${t}: no se amplían permisos ni se des-revoca`, async () => {
        await fails(C, "aal1", `update public.${t} set scopes = '{invoices:write,account:admin}'`);
        if (t === "api_keys") await fails(C, "aal1", `update public.api_keys set environment = 'live'`);
        // La revocada no es actualizable (0 filas); poner null en una activa se rechaza.
        await as(C, "aal1", `update public.${t} set revoked_at = null where revoked_at is not null`);
        await fails(C, "aal1", `update public.${t} set revoked_at = null`);
        const r = await one<{ n: number }>(`select count(*)::int as n from public.${t} where user_id = $1 and revoked_at is null`, [C]);
        expect(r.n).toBe(1); // solo la que ya estaba activa
      });

      it(`${t}: revocar fija la hora del servidor y es definitivo`, async () => {
        await as(C, "aal1", `update public.${t} set revoked_at = '2099-01-01' where revoked_at is null`);
        const r = await one<{ future: boolean; nulls: number }>(
          `select bool_or(revoked_at > now() + interval '1 minute') as future, count(*) filter (where revoked_at is null)::int as nulls from public.${t} where user_id = $1`,
          [C],
        );
        expect(r).toEqual({ future: false, nulls: 0 });
        await as(C, "aal1", `update public.${t} set revoked_at = null`);
        expect((await one<{ n: number }>(`select count(*)::int as n from public.${t} where user_id = $1 and revoked_at is null`, [C])).n).toBe(0);
      });
    }
  });

  describe("4. columnas reservadas al servidor", () => {
    it("el cliente no fija precio ni encargo firmado al pedir un servicio", async () => {
      await fails(C, "aal1", `insert into public.cases (client_id, service_id, title, quoted_amount) values ($1, 'renta', 'x', 0.01)`, [C]);
      await fails(C, "aal1", `insert into public.cases (client_id, service_id, title, engagement_signed_at) values ($1, 'renta', 'x', now())`, [C]);
      await as(C, "aal1", `insert into public.cases (client_id, service_id, title) values ($1, 'renta', 'Pedido legítimo')`, [C]);
    });

    it("el cliente no falsifica revisión, autorización ni justificante de una declaración", async () => {
      await fails(
        C,
        "aal1",
        `insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, reviewed_by, reviewed_at, authorized_at, filed_at, receipt_csv) values ($1, '130', 2026, '1T', 'draft', '{}', 'v', $2, now(), now(), now(), 'FAKE')`,
        [C, PRO2],
      );
      await as(C, "aal1", `insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version) values ($1, '130', 2026, '1T', 'draft', '{}', 'v')`, [C]);
      await fails(C, "aal1", `update public.tax_filings set receipt_csv = 'FAKE' where owner_id = $1`, [C]);
      await fails(C, "aal1", `update public.tax_filings set authorized_at = now() where owner_id = $1`, [C]);
      await fails(C, "aal1", `update public.tax_filings set status = 'reviewed' where owner_id = $1`, [C]);
      await as(C, "aal1", `update public.tax_filings set calculation = '{"x":1}' where owner_id = $1`, [C]);
    });
  });

  describe("5. referencias entre clientes y documentos", () => {
    it("no se registra un documento en la carpeta de otro ni con estado elegido", async () => {
      await fails(C, "aal1", `insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x.pdf', 'application/pdf', 1, 'c1')`, [C, `${B}/robado.pdf`]);
      await fails(C, "aal1", `insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256, status) values ($1, $2, 'x.pdf', 'application/pdf', 1, 'c2', 'confirmed')`, [C, `${C}/x.pdf`]);
      // El alta la hace el servidor (migración 20261201001400): el cliente ya no puede dar de alta documentos.
      await fails(C, "aal1", `insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x.pdf', 'application/pdf', 1, 'c3')`, [C, `${C}/x.pdf`]);
      await asService(`insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x.pdf', 'application/pdf', 1, 'c3')`, [C, `${C}/x.pdf`]);
      await fails(C, "aal1", `update public.documents set status = 'confirmed' where owner_id = $1`, [C]);
      await fails(C, "aal1", `update public.documents set extraction = '{}' where owner_id = $1`, [C]);
      await fails(C, "aal1", `update public.documents set storage_path = $2 where owner_id = $1`, [C, `${C}/otro.pdf`]);
    });

    it("ni el servidor puede guardar una ruta fuera de la carpeta del titular", async () => {
      await expect(
        asService(`insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'x.pdf', 'application/pdf', 1, 'c4')`, [C, `${B}/x.pdf`]),
      ).rejects.toThrow();
    });

    it("una factura no puede apuntar al documento ni a la factura de otro cliente", async () => {
      const ins = `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents, document_id, rectifies_invoice_id) values ($1, 'received', '2026-03-05', 1, 1, $2, $3)`;
      await fails(C, "aal1", ins, [C, bDoc, null]);
      await fails(C, "aal1", ins, [C, null, bInv]);
      const own = (await one<{ id: string }>(`select id from public.documents where owner_id = $1`, [C])).id;
      await as(C, "aal1", ins, [C, own, null]);
    });

    it("el servidor tampoco enlaza un justificante de otro cliente a una declaración", async () => {
      await expect(asService(`update public.tax_filings set receipt_document_id = $2 where owner_id = $1`, [C, bDoc])).rejects.toThrow();
    });
  });

  describe("6. registro de auditoría solo de inserción", () => {
    it("nadie actualiza, borra ni vacía el registro, tampoco service_role", async () => {
      await asService(`insert into public.audit_log (actor_kind, action, client_id) values ('staff', 'profile.read', $1)`, [C]);
      await expect(asService(`update public.audit_log set action = 'nada'`)).rejects.toThrow();
      await expect(asService(`delete from public.audit_log`)).rejects.toThrow();
      await expect(asService(`truncate public.audit_log`)).rejects.toThrow();
      await expect(db.query(`delete from public.audit_log`)).rejects.toThrow(/append-only/);
      expect((await one<{ n: number }>(`select count(*)::int as n from public.audit_log where client_id = $1`, [C])).n).toBe(1);
    });
  });

  describe("7. consentimiento de privacidad", () => {
    const D = "77777777-7777-7777-7777-777777777777";
    const E = "88888888-8888-8888-8888-888888888888";

    it("la hora la pone el servidor y se guarda la versión de la política", async () => {
      await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'd@example.test', $2)`, [
        D,
        JSON.stringify({ privacy_accepted: true, privacy_policy_version: "2026-11", privacy_accepted_at: "2001-01-01" }),
      ]);
      const p = await one<{ recent: boolean; v: string }>(`select privacy_accepted_at > now() - interval '1 minute' as recent, privacy_policy_version as v from public.profiles where id = $1`, [D]);
      expect(p).toEqual({ recent: true, v: "2026-11" });
    });

    it("una fecha enviada por el cliente no cuenta como consentimiento y datos raros no rompen el alta", async () => {
      await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'e@example.test', $2)`, [
        E,
        JSON.stringify({ privacy_accepted_at: "2001-01-01", privacy_accepted: "quizá", privacy_policy_version: "x".repeat(500) }),
      ]);
      expect(await one(`select privacy_accepted_at, privacy_policy_version from public.profiles where id = $1`, [E])).toEqual({ privacy_accepted_at: null, privacy_policy_version: null });
    });

    it("el usuario no puede cambiar su consentimiento por update directo, pero sí sus datos", async () => {
      await fails(D, "aal1", `update public.profiles set privacy_accepted_at = '2001-01-01' where id = $1`, [D]);
      await fails(D, "aal1", `update public.profiles set privacy_policy_version = 'vieja' where id = $1`, [D]);
      await fails(D, "aal1", `update public.profiles set marketing_consent_at = '2001-01-01' where id = $1`, [D]);
      await as(D, "aal1", `update public.profiles set full_name = 'Dolores' where id = $1`, [D]);
    });

    it("el consentimiento comercial se da y se retira con hora del servidor", async () => {
      await as(D, "aal1", `select public.set_marketing_consent(true)`);
      expect((await one<{ ok: boolean }>(`select marketing_consent_at > now() - interval '1 minute' as ok from public.profiles where id = $1`, [D])).ok).toBe(true);
      await as(D, "aal1", `select public.set_marketing_consent(false)`);
      expect((await one<{ m: unknown }>(`select marketing_consent_at as m from public.profiles where id = $1`, [D])).m).toBeNull();
    });
  });

  describe("Privilegios por defecto de Supabase", () => {
    it("anon no ejecuta funciones de public", async () => {
      await expect(as(null, "aal1", `select public.set_marketing_consent(true)`)).rejects.toThrow();
    });
  });
});

// ---------------------------------------------------------------------------
// Endurecimiento, segunda auditoría.
// ---------------------------------------------------------------------------
describe("Endurecimiento (2ª auditoría)", () => {
  const F = "99999999-9999-9999-9999-999999999999";

  beforeAll(async () => {
    await db.query(`insert into auth.users (id, email) values ($1, 'f@example.test')`, [F]);
  });

  describe("8. storage: carpetas que no son un uuid", () => {
    it("un objeto fuera de una carpeta de usuario no rompe los listados ni lo ve nadie", async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('documents', 'tmp/x.pdf'), ('documents', 'suelto.pdf')`);
      const r = await as<{ name: string }>(F, "aal1", `select name from storage.objects`);
      expect(r).toEqual([]);
      const adm = await as<{ name: string }>(ADMIN, "aal2", `select name from storage.objects where bucket_id = 'documents'`);
      expect(adm.map((x) => x.name)).not.toContain("tmp/x.pdf");
      expect(adm.map((x) => x.name)).not.toContain("suelto.pdf");
    });
  });

  describe("9. no se destruyen pruebas: documentos de facturas confirmadas y justificantes", () => {
    // Documentos y archivos los da de alta el servidor (migración 20261201001400); el borrado sigue siendo del cliente.
    const docIns = `insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, 'f.pdf', 'application/pdf', 5, $3) returning id`;

    it("no se borra el documento de una factura no borrador (ni se desvincula)", async () => {
      const doc = (await asService<{ id: string }>(docIns, [F, `${F}/factura.pdf`, "f1"]))[0].id;
      await as(F, "aal1", `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, total_cents, status, document_id) values ($1, 'received', 'F-1', '2026-04-01', 1, 1, 'confirmed', $2)`, [F, doc]);
      await as(F, "aal1", `delete from public.documents where id = $1`, [doc]);
      expect(await one(`select document_id from public.invoices where number = 'F-1'`)).toEqual({ document_id: doc });
      expect((await one<{ n: number }>(`select count(*)::int as n from public.documents where id = $1`, [doc])).n).toBe(1);
    });

    it("el documento de un borrador sí se puede borrar", async () => {
      const doc = (await asService<{ id: string }>(docIns, [F, `${F}/borrador.pdf`, "f2"]))[0].id;
      await as(F, "aal1", `insert into public.invoices (owner_id, direction, number, issue_date, base_cents, total_cents, status, document_id) values ($1, 'received', 'F-2', '2026-04-02', 1, 1, 'draft', $2)`, [F, doc]);
      expect((await as(F, "aal1", `delete from public.documents where id = $1 returning id`, [doc])).length).toBe(1);
    });

    it("no se borra el archivo de storage de un justificante ni el de una factura confirmada", async () => {
      const receiptPath = `${F}/justificante.pdf`;
      await asService(`insert into storage.objects (bucket_id, name) values ('documents', $1), ('documents', $2), ('documents', $3)`, [receiptPath, `${F}/factura.pdf`, `${F}/libre.pdf`]);
      const doc = (await asService<{ id: string }>(docIns, [F, receiptPath, "f3"]))[0].id;
      await asService(
        `insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version, authorized_at, filed_at, receipt_csv, receipt_document_id) values ($1, '303', 2026, '1T', 'filed', '{}', 'v', now(), now(), 'CSV-OK', $2)`,
        [F, doc],
      );
      await as(F, "aal1", `delete from storage.objects where name = any($1)`, [[receiptPath, `${F}/factura.pdf`]]);
      expect((await one<{ n: number }>(`select count(*)::int as n from storage.objects where name = any($1)`, [[receiptPath, `${F}/factura.pdf`]])).n).toBe(2);
      // Un archivo sin valor probatorio se sigue pudiendo borrar.
      expect((await as(F, "aal1", `delete from storage.objects where name = $1 returning name`, [`${F}/libre.pdf`])).length).toBe(1);
    });
  });

  describe("10. límites de tamaño en lo que escribe el cliente", () => {
    const long = (n: number) => "x".repeat(n);
    const inv = (col: string) =>
      `insert into public.invoices (owner_id, direction, issue_date, base_cents, total_cents, ${col}) values ($1, 'received', '2026-05-01', 1, 1, $2)`;

    it("facturas: textos y desglose acotados como en el formulario", async () => {
      for (const [col, max] of [["number", 60], ["series", 20], ["counterparty_name", 200], ["counterparty_tax_id", 20], ["concept", 500], ["category", 60]] as const) {
        await fails(F, "aal1", inv(col), [F, long(max + 1)]);
      }
      await as(F, "aal1", inv("concept"), [F, long(500)]);
      await fails(F, "aal1", inv("vat_breakdown"), [F, JSON.stringify({ pad: long(5000) })]);
    });

    it("perfil, documentos, expedientes y mensajes acotados", async () => {
      await fails(F, "aal1", `update public.profiles set full_name = $2 where id = $1`, [F, long(121)]);
      await fails(F, "aal1", `update public.profiles set activity_description = $2 where id = $1`, [F, long(301)]);
      // El alta es del servidor; aun así la base de datos acota el nombre.
      await expect(asService(`insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) values ($1, $2, $3, 'application/pdf', 5, 'f9')`, [F, `${F}/largo.pdf`, long(256)])).rejects.toThrow();
      await fails(F, "aal1", `insert into public.cases (client_id, service_id, title) values ($1, 'renta', $2)`, [F, long(201)]);
      const caseId = (await as<{ id: string }>(F, "aal1", `insert into public.cases (client_id, service_id, title) values ($1, 'renta', 'ok') returning id`, [F]))[0].id;
      await fails(F, "aal1", `insert into public.case_messages (case_id, author_id, body) values ($1, $2, $3)`, [caseId, F, long(10001)]);
      await as(F, "aal1", `insert into public.case_messages (case_id, author_id, body) values ($1, $2, $3)`, [caseId, F, long(10000)]);
    });
  });

  describe("11. privilegios por defecto para objetos futuros", () => {
    it("una tabla o función creada después no nace abierta a anon/authenticated", async () => {
      await db.exec(`create table public.zz_later (x int); create function public.zz_later_fn() returns int language sql as 'select 1';`);
      try {
        const t = await one<{ a: boolean; u: boolean }>(`select has_table_privilege('anon', 'public.zz_later', 'select') as a, has_table_privilege('authenticated', 'public.zz_later', 'select') as u`);
        expect(t).toEqual({ a: false, u: false });
        const f = await one<{ acl: string | null }>(`select proacl::text as acl from pg_proc where proname = 'zz_later_fn'`);
        expect(f.acl ?? "").not.toMatch(/(anon|authenticated)=/);
      } finally {
        await db.exec(`drop table public.zz_later; drop function public.zz_later_fn();`);
      }
    });
  });
});
