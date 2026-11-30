/**
 * Cross-tenant / role access check against the real database (issues #79, #80 acceptance).
 *   npm run db:rls-check
 * Everything runs inside ONE transaction that is always rolled back: fictitious users, tenants and
 * cases are created, each identity reads through RLS as `authenticated`, and nothing persists.
 * If the admin-core migration is not applied yet it is executed inside the same transaction, so the
 * check can run BEFORE `npm run db:migrate`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dbClient } from "./lib/db";

const client = dbClient();

const ids = {
  t1: "00000000-0000-4000-8000-000000000001",
  t2: "00000000-0000-4000-8000-000000000002",
  coA: "00000000-0000-4000-8000-0000000000a1",
  coB: "00000000-0000-4000-8000-0000000000b1",
  coC: "00000000-0000-4000-8000-0000000000c1",
  caseA: "00000000-0000-4000-8000-00000000ca5a",
  caseB: "00000000-0000-4000-8000-00000000ca5b",
  caseC: "00000000-0000-4000-8000-00000000ca5c",
  staff: "00000000-0000-4000-8000-0000000005f1",
  ext: "00000000-0000-4000-8000-0000000000e1",
  client: "00000000-0000-4000-8000-0000000000c2",
  other: "00000000-0000-4000-8000-0000000000f2",
  lawyer: "00000000-0000-4000-8000-0000000001a1",
};

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"}  ${label}${ok ? "" : ` — got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`,
  );
}

async function as<T>(user: string, aal: "aal1" | "aal2", fn: () => Promise<T>): Promise<T> {
  await client.query("savepoint s");
  await client.query("set local role authenticated");
  await client.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: user, role: "authenticated", aal }),
  ]);
  try {
    return await fn();
  } finally {
    await client.query("rollback to savepoint s");
  }
}

const visibleCases = async () =>
  (await client.query<{ id: string }>("select id from public.cases order by id")).rows.map(
    (r) => r.id,
  );

async function main() {
  await client.connect();
  await client.query("begin");
  const { rows } = await client.query("select to_regclass('public.cases') as t");
  if (!rows[0].t) {
    await client.query(
      readFileSync(
        join(process.cwd(), "supabase/migrations/20261023000000_admin_core.sql"),
        "utf8",
      ),
    );
    console.log("(admin-core migration executed inside the rolled-back transaction)");
  }

  for (const u of [ids.staff, ids.ext, ids.client, ids.other, ids.lawyer])
    await client.query(
      "insert into auth.users (id, aud, role, email) values ($1, 'authenticated', 'authenticated', $2)",
      [u, `${u.slice(-4)}@example.invalid`],
    );
  await client.query(
    "insert into public.organisations (id, name) values ($1, 'Tenant A (test)'), ($2, 'Tenant B (test)')",
    [ids.t1, ids.t2],
  );
  await client.query(
    `insert into public.companies (id, tenant_id, legal_name, country) values
       ($1, $4, 'Instalaciones Ficticias SL', 'ES'), ($2, $4, 'Otra Ficticia SL', 'ES'), ($3, $5, 'Exemple SAS', 'FR')`,
    [ids.coA, ids.coB, ids.coC, ids.t1, ids.t2],
  );
  const insertCase = (id: string, tenant: string, company: string) =>
    client.query(
      `insert into public.cases (id, tenant_id, company_id, direction, origin_country, destination_country, sector,
         service_description, planned_start) values ($1, $2, $3, 'outbound_from_spain', 'ES', 'FR', 'installations',
         'Montaje ficticio', '2027-03-01')`,
      [id, tenant, company],
    );
  await insertCase(ids.caseA, ids.t1, ids.coA);
  await insertCase(ids.caseB, ids.t1, ids.coB);
  await insertCase(ids.caseC, ids.t2, ids.coC);
  await client.query(
    `insert into public.memberships (user_id, tenant_id, role, company_id) values
       ($1, $5, 'case_manager', null), ($2, $5, 'external_collaborator', null), ($3, $5, 'client_admin', $6),
       ($4, $7, 'superadmin', null), ($8, $5, 'responsible_lawyer', null)`,
    [ids.staff, ids.ext, ids.client, ids.other, ids.t1, ids.coA, ids.t2, ids.lawyer],
  );
  await client.query("insert into public.case_assignments (case_id, user_id) values ($1, $2)", [
    ids.caseA,
    ids.ext,
  ]);
  await client.query(
    "insert into public.audit_log (tenant_id, action, entity) values ($1, 'test', 'case')",
    [ids.t1],
  );

  check("staff with MFA sees its tenant's cases only", await as(ids.staff, "aal2", visibleCases), [
    ids.caseA,
    ids.caseB,
  ]);
  check("staff without MFA sees nothing", await as(ids.staff, "aal1", visibleCases), []);
  // D-054: an exempted SUPERADMIN works at aal1; the flag on any other role changes nothing.
  await client.query("update public.memberships set mfa_exempt = true where user_id = $1", [
    ids.staff,
  ]);
  check(
    "exempt flag on a non-superadmin is ignored",
    await as(ids.staff, "aal1", visibleCases),
    [],
  );
  await client.query("update public.memberships set mfa_exempt = false where user_id = $1", [
    ids.staff,
  ]);
  check("superadmin without MFA sees nothing", await as(ids.other, "aal1", visibleCases), []);
  await client.query("update public.memberships set mfa_exempt = true where user_id = $1", [
    ids.other,
  ]);
  check("exempt superadmin sees its tenant at aal1", await as(ids.other, "aal1", visibleCases), [
    ids.caseC,
  ]);
  await client.query("update public.memberships set mfa_exempt = false where user_id = $1", [
    ids.other,
  ]);
  check(
    "external collaborator sees only the assigned case",
    await as(ids.ext, "aal2", visibleCases),
    [ids.caseA],
  );
  check(
    "external collaborator without MFA sees nothing",
    await as(ids.ext, "aal1", visibleCases),
    [],
  );
  check("client sees only its company's case", await as(ids.client, "aal1", visibleCases), [
    ids.caseA,
  ]);
  check(
    "other tenant's superadmin sees only its tenant",
    await as(ids.other, "aal2", visibleCases),
    [ids.caseC],
  );
  check(
    "case manager cannot read the audit log",
    await as(
      ids.staff,
      "aal2",
      async () => (await client.query("select count(*)::int as n from public.audit_log")).rows[0].n,
    ),
    0,
  );
  check(
    "responsible lawyer reads the audit log",
    await as(
      ids.lawyer,
      "aal2",
      async () => (await client.query("select count(*)::int as n from public.audit_log")).rows[0].n,
    ),
    1,
  );
  check(
    "client cannot see another company",
    await as(ids.client, "aal1", async () =>
      (await client.query("select id from public.companies order by id")).rows.map((r) => r.id),
    ),
    [ids.coA],
  );
  check(
    "sessions cannot write cases",
    await as(ids.staff, "aal2", async () => {
      try {
        await client.query("update public.cases set stage = 'closed'");
        return "allowed";
      } catch (e) {
        return (e as { code?: string }).code;
      }
    }),
    "42501",
  );
  await client.query("savepoint a");
  check(
    "audit log is append-only even for the owner role",
    await client.query("update public.audit_log set action = 'x'").then(
      () => "allowed",
      (e: Error) => (e.message.includes("append-only") ? "blocked" : e.message),
    ),
    "blocked",
  );
  await client.query("rollback to savepoint a");

  // Lead pipeline (#82): only known stages; events are append-only; sessions cannot read leads.
  const leadId = "00000000-0000-4000-8000-00000000ead1";
  await client.query(
    `insert into public.leads (id, locale, country, company, contact, posting, needs, consents)
       values ($1, 'es', 'francia', '{"name":"Ficticia SL"}', '{}', '{}', '{}', '{}')`,
    [leadId],
  );
  await client.query("savepoint b");
  check(
    "leads reject an unknown stage",
    await client.query("update public.leads set status = 'accepted' where id = $1", [leadId]).then(
      () => "allowed",
      (e: { code?: string }) => e.code,
    ),
    "23514",
  );
  await client.query("rollback to savepoint b");
  await client.query(
    "insert into public.lead_events (lead_id, from_status, to_status) values ($1, 'pending_review', 'contacted')",
    [leadId],
  );
  await client.query("savepoint c");
  check(
    "lead events are append-only",
    await client.query("update public.lead_events set to_status = 'won'").then(
      () => "allowed",
      (e: Error) => (e.message.includes("append-only") ? "blocked" : e.message),
    ),
    "blocked",
  );
  await client.query("rollback to savepoint c");
  for (const table of ["leads", "lead_events"])
    check(
      `sessions cannot read ${table}`,
      await as(ids.staff, "aal2", () =>
        client.query(`select count(*) from public.${table}`).then(
          () => "readable",
          (e: { code?: string }) => e.code,
        ),
      ),
      "42501",
    );

  // Lead → case conversion (#82): one case per lead; companies deduplicated by tax id only.
  await client.query("update public.cases set lead_id = $1 where id = $2", [leadId, ids.caseA]);
  await client.query("savepoint d");
  check(
    "a lead cannot produce two cases",
    await client
      .query("update public.cases set lead_id = $1 where id = $2", [leadId, ids.caseB])
      .then(
        () => "allowed",
        (e: { code?: string }) => e.code,
      ),
    "23505",
  );
  await client.query("rollback to savepoint d");
  await client.query("update public.companies set tax_id = 'b12345678' where id = $1", [ids.coA]);
  await client.query("savepoint e");
  check(
    "a tax id is unique per tenant (case-insensitive)",
    await client
      .query("update public.companies set tax_id = 'B12345678' where id = $1", [ids.coB])
      .then(
        () => "allowed",
        (e: { code?: string }) => e.code,
      ),
    "23505",
  );
  await client.query("rollback to savepoint e");

  // Legal trackers (#91–#93): same visibility as the case; history append-only.
  const { rows: tr } = await client.query(
    "insert into public.case_records (case_id, kind, subject, status) values ($1, 'a1', 'w-1', 'info_needed') returning id",
    [ids.caseA],
  );
  await client.query(
    "insert into public.case_record_events (record_id, version, to_status) values ($1, 1, 'info_needed')",
    [tr[0].id],
  );
  const records = () =>
    client.query("select count(*)::int as n from public.case_records").then((r) => r.rows[0].n);
  check("client sees its case's trackers", await as(ids.client, "aal1", records), 1);
  check("another tenant sees no trackers", await as(ids.other, "aal2", records), 0);
  // #84: internal working records (wage sheet, diagnostic memo) and all events are not the client's.
  await client.query(
    "insert into public.case_records (case_id, kind, subject, status) values ($1, 'wage', 'review', 'in_review')",
    [ids.caseA],
  );
  check("client does not see internal records", await as(ids.client, "aal1", records), 1);
  // #106: an external collaborator sees only the record kinds of its assignment, never the wage
  // sheet or diagnostic memo; an expired or revoked assignment hides the case entirely.
  await client.query(
    "update public.case_assignments set scope = '{a1}', task = 'A1 (prueba)' where user_id = $1",
    [ids.ext],
  );
  check("collaborator sees only its scoped record (A1)", await as(ids.ext, "aal2", records), 1);
  await client.query("update public.case_assignments set scope = '{}' where user_id = $1", [
    ids.ext,
  ]);
  check("collaborator with no scope sees no records", await as(ids.ext, "aal2", records), 0);
  await client.query(
    "update public.case_assignments set expires_at = now() - interval '1 minute' where user_id = $1",
    [ids.ext],
  );
  check("expired assignment hides the case", await as(ids.ext, "aal2", visibleCases), []);
  await client.query(
    "update public.case_assignments set expires_at = null, revoked_at = now() where user_id = $1",
    [ids.ext],
  );
  check("revoked assignment hides the case", await as(ids.ext, "aal2", visibleCases), []);
  await client.query(
    "update public.case_assignments set revoked_at = null, scope = '{a1}' where user_id = $1",
    [ids.ext],
  );
  await client.query(
    "insert into public.partners (tenant_id, name, country, kind) values ($1, 'Asesor ficticio', 'FR', 'origin_payroll_adviser')",
    [ids.t1],
  );
  const partners = () =>
    client.query("select count(*)::int as n from public.partners").then((r) => r.rows[0].n);
  check("collaborator cannot read the partner directory", await as(ids.ext, "aal2", partners), 0);
  check("client cannot read the partner directory", await as(ids.client, "aal1", partners), 0);
  check("staff reads the partner directory", await as(ids.staff, "aal2", partners), 1);
  // #106 step 2: a collaborator reads only its own submissions; clients never; staff of the tenant.
  await client.query(
    "insert into public.partner_submissions (case_id, user_id, kind, subject, data) values ($1, $2, 'a1', 'w-1', '{}'), ($1, $3, 'a1', 'w-1', '{}')",
    [ids.caseA, ids.ext, ids.lawyer],
  );
  const subs = () =>
    client
      .query("select count(*)::int as n from public.partner_submissions")
      .then((r) => r.rows[0].n);
  check("collaborator reads only its own submissions", await as(ids.ext, "aal2", subs), 1);
  check("client cannot read submissions", await as(ids.client, "aal1", subs), 0);
  check("staff reads the tenant's submissions", await as(ids.staff, "aal2", subs), 2);
  check("other tenant reads no submissions", await as(ids.other, "aal2", subs), 0);
  // #86: case documents. Clients see their company's; a collaborator only categories in its scope
  // (A1, never payslips); other tenants nothing.
  await client.query(
    `insert into public.case_documents (case_id, tenant_id, category, storage_path, mime, size_bytes, sha256)
     values ($1, $2, 'a1', 'p/a1', 'application/pdf', 10, repeat('a', 64)),
            ($1, $2, 'payslip', 'p/pay', 'application/pdf', 10, repeat('b', 64))`,
    [ids.caseA, ids.t1],
  );
  const docs = () =>
    client.query("select count(*)::int as n from public.case_documents").then((r) => r.rows[0].n);
  check("staff sees the case documents", await as(ids.staff, "aal2", docs), 2);
  check("client sees its case's documents", await as(ids.client, "aal1", docs), 2);
  check("collaborator (scope a1) sees only the A1", await as(ids.ext, "aal2", docs), 1);
  check("other tenant sees no documents", await as(ids.other, "aal2", docs), 0);
  // #101: engagements are read by staff and the client's company; never collaborators or others.
  await client.query(
    `insert into public.engagements (case_id, tenant_id, version, scope, countries, worker_count)
     values ($1, $2, 1, 'Alcance de prueba', '{FR}', 2)`,
    [ids.caseA, ids.t1],
  );
  const engs = () =>
    client.query("select count(*)::int as n from public.engagements").then((r) => r.rows[0].n);
  check("staff sees the engagement", await as(ids.staff, "aal2", engs), 1);
  check("client sees its engagement", await as(ids.client, "aal1", engs), 1);
  check("collaborator does not see the engagement", await as(ids.ext, "aal2", engs), 0);
  check("other tenant sees no engagement", await as(ids.other, "aal2", engs), 0);
  // #96: content revisions are staff-only (tenant); clients, collaborators and others see nothing.
  await client.query(
    `insert into public.content_revisions (tenant_id, doc_id, locale, version, data)
     values ($1, 'guide/certificado-a1', 'es', 1, '{}')`,
    [ids.t1],
  );
  const revs = () =>
    client
      .query("select count(*)::int as n from public.content_revisions")
      .then((r) => r.rows[0].n);
  check("staff reads content revisions", await as(ids.staff, "aal2", revs), 1);
  check("client cannot read content revisions", await as(ids.client, "aal1", revs), 0);
  check("collaborator cannot read content revisions", await as(ids.ext, "aal2", revs), 0);
  check("other tenant reads no content revisions", await as(ids.other, "aal2", revs), 0);
  // #102: internal prices, time and costs are staff-only.
  await client.query(
    "insert into public.quotes (case_id, version, status, net_cents, data) values ($1, 1, 'draft', 76500, '{}')",
    [ids.caseA],
  );
  const quotes = () =>
    client.query("select count(*)::int as n from public.quotes").then((r) => r.rows[0].n);
  check("client cannot read internal quotes", await as(ids.client, "aal1", quotes), 0);
  check("staff reads quotes", await as(ids.staff, "aal2", quotes), 1);
  // #127: the internal workflow JSON is never served to a session, whatever the role.
  const workflowCol = () =>
    client.query("select workflow from public.cases limit 1").then(
      () => "allowed",
      (e: { code?: string }) => e.code,
    );
  check("client cannot read cases.workflow", await as(ids.client, "aal1", workflowCol), "42501");
  check(
    "staff session cannot read cases.workflow",
    await as(ids.staff, "aal2", workflowCol),
    "42501",
  );
  check(
    "client still reads its case's other columns",
    await as(ids.client, "aal1", () =>
      client.query("select id, stage from public.cases").then((r) => r.rows.length),
    ),
    1,
  );
  check("staff sees internal records", await as(ids.staff, "aal2", records), 2);
  const events = () =>
    client
      .query("select count(*)::int as n from public.case_record_events")
      .then((r) => r.rows[0].n);
  check("client sees no internal event history", await as(ids.client, "aal1", events), 0);
  check("staff sees the event history", await as(ids.staff, "aal2", events), 1);
  const invites = () =>
    client
      .query("select count(*)::int as n from public.client_invitations")
      .then((r) => r.rows[0].n);
  await client.query(
    "insert into public.client_invitations (tenant_id, company_id, email, role, token_hash, expires_at) select tenant_id, company_id, 'x@y.test', 'client_contributor', repeat('a', 64), now() + interval '1 day' from public.cases where id = $1",
    [ids.caseA],
  );
  check("client cannot read invitations", await as(ids.client, "aal1", invites), 0);
  check("staff reads invitations", await as(ids.staff, "aal2", invites), 1);
  await client.query("savepoint f");
  check(
    "tracker history is append-only",
    await client.query("update public.case_record_events set to_status = 'issued'").then(
      () => "allowed",
      (e: Error) => (e.message.includes("append-only") ? "blocked" : e.message),
    ),
    "blocked",
  );
  await client.query("rollback to savepoint f");

  // S16-08 tariff sheet: staff-only by role, never clients or collaborators; drafts never public.
  const { rows: tariffTable } = await client.query("select to_regclass('public.tariffs') as t");
  // When the migration runs here, its seed also loads the owner's 10 draft tariffs for the test
  // tenants (they already exist); when it was applied earlier, the test tenants get none.
  const seeded = tariffTable[0].t ? 0 : 10;
  if (!tariffTable[0].t) {
    await client.query(
      readFileSync(join(process.cwd(), "supabase/migrations/20261115100000_tariffs.sql"), "utf8"),
    );
    console.log("(tariffs migration executed inside the rolled-back transaction)");
  }
  await client.query(
    "insert into public.tariffs (tenant_id, code, name, procedure, pricing_mode, price_cents, billing_unit) values ($1, 'TEST-T', 'Tarifa ficticia', 'SIPSI', 'fixed', 15000, 'declaracion')",
    [ids.t1],
  );
  const tariffsOfT1 = () =>
    client
      .query("select count(*)::int as n from public.tariffs where tenant_id = $1", [ids.t1])
      .then((r) => r.rows[0].n);
  check(
    "responsible lawyer with MFA reads its tenant tariffs",
    await as(ids.lawyer, "aal2", tariffsOfT1),
    seeded + 1,
  );
  check(
    "the seed loads only internal drafts",
    (
      await client.query(
        "select count(*)::int as n from public.tariffs where tenant_id = $1 and (status <> 'draft' or visibility <> 'internal')",
        [ids.t1],
      )
    ).rows[0].n,
    0,
  );
  check("lawyer without MFA reads no tariffs", await as(ids.lawyer, "aal1", tariffsOfT1), 0);
  check("case manager cannot read tariffs", await as(ids.staff, "aal2", tariffsOfT1), 0);
  check("collaborator cannot read tariffs", await as(ids.ext, "aal2", tariffsOfT1), 0);
  check("client cannot read tariffs", await as(ids.client, "aal1", tariffsOfT1), 0);
  check("another tenant superadmin cannot read them", await as(ids.other, "aal2", tariffsOfT1), 0);
  const blocked = async (label: string, sql: string, params: unknown[], expect: RegExp) => {
    await client.query("savepoint t");
    const r = await client.query(sql, params).then(
      () => "allowed",
      (e: Error) => (expect.test(e.message) ? "blocked" : e.message),
    );
    await client.query("rollback to savepoint t");
    check(label, r, "blocked");
  };
  await blocked(
    "a draft tariff cannot be public",
    "insert into public.tariffs (tenant_id, code, name, procedure, pricing_mode, price_cents, billing_unit, visibility) values ($1, 'TEST-P', 'Pública ficticia', 'SIPSI', 'fixed', 100, 'tramite', 'public')",
    [ids.t1],
    /tariffs_public_only_approved/,
  );
  await blocked(
    "a manual tariff cannot carry an automatic price",
    "insert into public.tariffs (tenant_id, code, name, procedure, pricing_mode, price_cents, billing_unit) values ($1, 'TEST-M', 'Manual ficticia', 'Inspección', 'manual', 100, 'expediente')",
    [ids.t1],
    /tariffs_price_mode/,
  );
  await client.query(
    "insert into public.tariff_versions (tenant_id, tariff_id, version, action, snapshot) select tenant_id, id, 1, 'create', '{}' from public.tariffs where code = 'TEST-T'",
  );
  await blocked(
    "tariff history is append-only",
    "update public.tariff_versions set action = 'update' where tenant_id = $1",
    [ids.t1],
    /append-only/,
  );
  check(
    "a signed-in session cannot write tariffs directly",
    await as(ids.lawyer, "aal2", () =>
      client.query("update public.tariffs set price_cents = 1 where tenant_id = $1", [ids.t1]).then(
        () => "allowed",
        (e: Error) => (/permission denied/.test(e.message) ? "blocked" : e.message),
      ),
    ),
    "blocked",
  );

  // S16-09…S16-11 commercial tables: staff-only by role; constraints guard approval and sending.
  const { rows: commercialTable } = await client.query(
    "select to_regclass('public.proposals') as t",
  );
  if (!commercialTable[0].t) {
    await client.query(
      readFileSync(
        join(process.cwd(), "supabase/migrations/20261116100000_commercial.sql"),
        "utf8",
      ),
    );
    console.log("(commercial migration executed inside the rolled-back transaction)");
  }
  const { rows: pr } = await client.query(
    "insert into public.partners (tenant_id, name, country, kind) values ($1, 'Représentant fictif', 'FR', 'destination_representative') returning id",
    [ids.t1],
  );
  await client.query(
    "insert into public.partner_agreements (tenant_id, partner_id, country, functions, purchase_cents, purchase_unit, valid_from) values ($1, $2, 'FR', '{representation}', 8000, 'mes', '2026-11-01')",
    [ids.t1, pr[0].id],
  );
  await client.query(
    "insert into public.proposals (tenant_id, number, client, posting, tax, valid_until, payment_terms) values ($1, 'P-2026-9999', '{}', '{}', '{}', '2026-12-31', 'Transferencia bancaria')",
    [ids.t1],
  );
  const countOf = (table: string) => () =>
    client
      .query(`select count(*)::int as n from public.${table} where tenant_id = $1`, [ids.t1])
      .then((r) => r.rows[0].n);
  for (const table of ["proposals", "partner_agreements"]) {
    check(`responsible lawyer reads ${table}`, await as(ids.lawyer, "aal2", countOf(table)), 1);
    check(`case manager cannot read ${table}`, await as(ids.staff, "aal2", countOf(table)), 0);
    check(`collaborator cannot read ${table}`, await as(ids.ext, "aal2", countOf(table)), 0);
    check(`client cannot read ${table}`, await as(ids.client, "aal1", countOf(table)), 0);
    check(`another tenant cannot read ${table}`, await as(ids.other, "aal2", countOf(table)), 0);
  }
  await blocked(
    "a proposal cannot be sent without approval",
    "update public.proposals set status = 'sent', token_hash = 'x' where tenant_id = $1",
    [ids.t1],
    /proposals_sent_needs_approval/,
  );
  await blocked(
    "an agreement cannot be approved without a verified mandate",
    "update public.partner_agreements set status = 'approved', approved_at = now() where tenant_id = $1",
    [ids.t1],
    /partner_agreements_approval/,
  );
  await client.query(
    "insert into public.proposal_events (tenant_id, proposal_id, version, action) select tenant_id, id, 1, 'create' from public.proposals where number = 'P-2026-9999'",
  );
  await blocked(
    "proposal history is append-only",
    "delete from public.proposal_events where tenant_id = $1",
    [ids.t1],
    /append-only/,
  );
  check(
    "a signed-in session cannot number proposals",
    await as(ids.lawyer, "aal2", () =>
      client.query("select public.next_proposal_number($1)", [ids.t1]).then(
        () => "allowed",
        (e: Error) => (/permission denied/.test(e.message) ? "blocked" : e.message),
      ),
    ),
    "blocked",
  );

  await client.query("rollback");
  await client.end();
  console.log(
    failures
      ? `\n${failures} check(s) failed`
      : "\nall RLS checks passed (transaction rolled back)",
  );
  process.exitCode = failures ? 1 : 0;
}

main().catch(async (err) => {
  console.error((err as Error).message);
  await client.query("rollback").catch(() => {});
  await client.end().catch(() => {});
  process.exit(1);
});
