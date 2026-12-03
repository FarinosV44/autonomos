import type { PGlite } from "@electric-sql/pglite";

const uuid = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
let seq = 0;

/** Datos de un titular en todas las tablas con titular (como service_role/propietario: saltan RLS). El usuario debe existir en auth.users. */
export async function seedUserData(db: PGlite, u: string, nif: string): Promise<void> {
  await db.query("update public.profiles set full_name = $2, tax_id = $3, marketing_consent_at = now() where id = $1", [u, "Nombre " + u.slice(0, 4), nif]);
  const inv = (n: string, direction: string, status: string, vf: string | null) =>
    db.query(
      "insert into public.invoices (owner_id, direction, number, issue_date, base_cents, vat_cents, total_cents, status, counterparty_name, vf_hash, vf_chain_seq) values ($1, $2, $3, '2026-03-10', 10000, 2100, 12100, $4, 'Cliente Uno SL', $5, $6) returning id",
      [u, direction, n, status, vf, vf ? 1 : null],
    );
  // Huella sintética del formato exigido; la misma en la factura (vf_hash) y en su registro de alta.
  const hash = "A".repeat(48) + u.replace(/-/g, "").slice(0, 16).toUpperCase();
  await inv("E-1", "issued", "confirmed", hash); // emitida con registro VeriFactu
  await inv("E-2", "issued", "confirmed", null); // emitida sin encadenar
  await inv("E-3", "issued", "void", null); // emitida anulada
  await inv("E-4", "issued", "draft", null); // borrador
  await inv("R-1", "received", "confirmed", null); // recibida
  // Registro VeriFactu (tablas de 20261203000100), cadena verificada de su NIF y una numeración reservada.
  const e1 = (await db.query<{ id: string }>("select id from public.invoices where owner_id = $1 and number = 'E-1'", [u])).rows[0].id;
  await db.query("insert into public.verifactu_chains (issuer_nif, owner_id, verified_at) values ($1, $2, now())", [nif, u]);
  // Certificado VeriFactu (20261203000200; encadenar exige uno vigente): metadatos y un cifrado ficticio que la exportación NO
  // debe incluir.
  await db.query(
    `insert into public.verifactu_certificates (owner_id, nif, kind, holder_name, issuer_name, fingerprint_sha256, not_before, not_after, key_enc, cert_enc)
     values ($1, $2, 'persona_fisica', 'TITULAR DE PRUEBA', 'AC DE PRUEBAS', $3, now() - interval '1 day', now() + interval '1 year', 'v1.Y2lmcmFkby1jbGF2ZQ==', 'v1.Y2lmcmFkby1jZXJ0')`,
    [u, nif, "B".repeat(64)],
  );
  const rec = (
    await db.query<{ id: string }>(
      `insert into public.verifactu_records (owner_id, issuer_nif, invoice_id, kind, chain_seq, hash, hash_input, num_serie, fecha_expedicion, tipo_factura, cuota_total_cents, importe_total_cents, generated_at, generated_at_text, xml, core_version)
       values ($1, $2, $3, 'alta', 1, $4, 'IDEmisorFactura=...', 'E-1', '2026-03-10', 'F1', 2100, 12100, '2026-03-10T10:00:00+01:00', '2026-03-10T10:00:00+01:00', '<sf:RegistroAlta/>', '1.0.0') returning id`,
      [u, nif, e1, hash],
    )
  ).rows[0].id;
  await db.query("update public.verifactu_chains set last_seq = 1, last_record_id = $2, last_hash = $3, last_num_serie = 'E-1', last_fecha_expedicion = '2026-03-10' where issuer_nif = $1", [nif, rec, hash]);
  await db.query("insert into public.invoice_number_sequences (owner_id, series, year, last_number) values ($1, 'E', 2026, 4)", [u]);
  // una corrección registrada por el disparador
  await db.query("update public.invoices set concept = 'Servicios' where owner_id = $1 and number = 'E-2'", [u]);
  seq++;
  await db.query(
    "insert into public.documents (owner_id, storage_path, original_name, mime_type, size_bytes, sha256, verified_at) values ($1, $2, 'ticket.jpg', 'image/jpeg', 1000, $3, now())",
    [u, u + "/" + uuid(seq) + ".jpg", "sha-" + u + seq],
  );
  await db.query("insert into public.simulations (owner_id, tool_id, input, result, calculation_id, ruleset_version) values ($1, 'irpf', '{}', '{}', 'calc_1', 'v1')", [u]);
  await db.query("insert into public.reminders (owner_id, due_date, title) values ($1, '2026-04-20', 'Modelo 303')", [u]);
  await db.query("insert into public.deadline_alerts (owner_id, model, days_before) values ($1, '303', 5)", [u]);
  await db.query("insert into public.document_rules (owner_id, issuer_tax_id, category) values ($1, 'B12345674', 'software')", [u]);
  await db.query("insert into public.account_balances (owner_id, balance_cents, balance_date) values ($1, 100000, '2026-03-01')", [u]);
  const stmt = (await db.query<{ id: string }>("insert into public.bank_statements (owner_id, source, account_label, movements_count) values ($1, 'norma43', '···· 6789', 1) returning id", [u])).rows[0].id;
  await db.query("insert into public.bank_movements (owner_id, statement_id, booking_date, value_date, amount_cents, concept, movement_hash) values ($1, $2, '2026-03-05', '2026-03-05', 12100, 'TRANSFERENCIA CLIENTE UNO', $3)", [u, stmt, "0".repeat(48) + u.replace(/-/g, "").slice(0, 16)]);
  await db.query("insert into public.fixed_assets (owner_id, name, kind, in_service_date, base_cents) values ($1, 'Portátil', 'equipos_informaticos', '2026-03-15', 150000)", [u]);
  await db.query("insert into public.usage_counters (user_id, period, metric, value) values ($1, '2026-03', 'assistant_messages', 4)", [u]);
  await db.query("insert into public.tax_filings (owner_id, model, fiscal_year, period, status, calculation, ruleset_version) values ($1, '303', 2026, '1T', 'draft', '{}', 'v1')", [u]);
  const conv = (await db.query<{ id: string }>("insert into public.assistant_conversations (owner_id, title) values ($1, 'Mi duda') returning id", [u])).rows[0].id;
  await db.query("insert into public.assistant_messages (conversation_id, owner_id, role, content) values ($1, $2, 'user', 'hola')", [conv, u]);
  await db.query("insert into public.assistant_usage (user_id, conversation_id, model, effort, api_calls, status) values ($1, $2, 'm', 'low', 1, 'ok')", [u, conv]);
  await db.query("insert into public.ai_connections (user_id, client_id, client_name, scopes) values ($1, 'c', 'Claude', '{calculators:use}')", [u]);
  await db.query("insert into public.api_keys (user_id, name, prefix, key_hash) values ($1, 'k', $2, 'hash')", [u, "cdr_live_" + u.slice(0, 4)]);
  await db.query("insert into public.user_plan_overrides (user_id, note) values ($1, 'nota interna')", [u]);
  await db.query(
    "insert into public.subscriptions (user_id, plan, status, stripe_customer_id, stripe_subscription_id) values ($1, 'digital', 'active', $2, $3) on conflict (user_id) do update set stripe_customer_id = excluded.stripe_customer_id, stripe_subscription_id = excluded.stripe_subscription_id, plan = 'digital'",
    [u, "cus_" + u.slice(0, 4), "sub_" + u.slice(0, 4)],
  );
  await db.query("insert into public.addon_purchases (user_id, pack_id, metric, quantity, remaining, stripe_checkout_session_id) values ($1, 'scans_25', 'ai_documents', 25, 25, $2)", [u, "cs_" + u.slice(0, 4)]);
  const c = (await db.query<{ id: string }>("insert into public.cases (client_id, service_id, title, status) values ($1, 'consulta', 'Consulta', 'closed') returning id", [u])).rows[0].id;
  await db.query("insert into public.case_messages (case_id, author_id, body) values ($1, $2, 'mensaje')", [c, u]);
  await db.query("insert into public.audit_log (actor_kind, actor_id, action, client_id, meta) values ('user', $1, 'profile.updated', $1, '{}')", [u]);
  await db.query("insert into public.email_log (user_id, kind, dedupe_key, status, provider_id, sent_at) values ($1, 'welcome', 'welcome', 'sent', 're_test', now())", [u]);
}
