-- =====================================================================
-- Cuadra · esquema inicial
-- Principios:
--  * RLS activado en TODAS las tablas. Sin política = denegado.
--  * Un cliente solo ve sus filas (auth.uid()).
--  * El personal (staff) solo accede con MFA (aal2) y, si es profesional,
--    únicamente a clientes con un expediente asignado y abierto.
--  * Las escrituras sensibles (suscripciones, estados de presentación,
--    webhooks) solo las hace el servidor con service_role.
--  * GRANT explícito en la misma migración (lección L-002 de patrimonIA).
-- =====================================================================

create extension if not exists pgcrypto;
create schema if not exists app_private;

-- Privilegios por defecto: lo que el propietario de las migraciones cree después en
-- "public" ya no nace con ALL para anon/authenticated (Supabase lo concede por defecto).
-- Cada tabla/función nueva debe llevar su GRANT explícito. Límites conocidos:
--  * Solo afecta a objetos creados por este rol (postgres); no a los de supabase_admin.
--  * EXECUTE a PUBLIC en funciones nuevas es un valor global de Postgres que no se puede
--    revocar por esquema: cada función nueva debe hacer `revoke all ... from public`.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- ---------------------------------------------------------------------
-- Personal (staff) y funciones de autorización
-- ---------------------------------------------------------------------
create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'professional', 'support')),
  display_name text not null,
  -- Titulación/colegiación verificada documentalmente; null = sin verificar (no se muestra).
  verified_credentials text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function app_private.aal2() returns boolean
language sql stable as $$ select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' $$;

create or replace function app_private.staff_role() returns text
language sql stable security definer set search_path = public as $$
  select s.role from public.staff s where s.user_id = auth.uid() and s.active
$$;

create or replace function app_private.is_admin() returns boolean
language sql stable as $$ select app_private.aal2() and app_private.staff_role() = 'admin' $$;

-- ---------------------------------------------------------------------
-- Perfil fiscal del cliente
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (length(full_name) <= 120),
  tax_id text check (tax_id is null or tax_id ~ '^[0-9A-Z]{9}$'),
  region text check (region in ('madrid', 'cataluna', 'valencia', 'andalucia', 'otra')),
  entity_type text not null default 'autonomo' check (entity_type in ('autonomo', 'sociedad', 'particular')),
  activity_description text check (length(activity_description) <= 300),
  iae_code text check (length(iae_code) <= 10),
  activity_start_date date,
  irpf_regime text default 'directa' check (irpf_regime in ('directa', 'modulos', 'exento_130')),
  vat_regime text default 'general' check (vat_regime in ('general', 'recargo_equivalencia', 'exento', 'criterio_caja')),
  flat_rate_until date,
  has_employees boolean not null default false,
  rents_premises boolean not null default false,
  intra_eu boolean not null default false,
  birth_year int check (birth_year between 1900 and 2026),
  descendants_ages int[] not null default '{}' check (cardinality(descendants_ages) <= 20 and 0 <= all (descendants_ages) and 120 >= all (descendants_ages)),
  onboarding_step text not null default 'start' check (length(onboarding_step) <= 30),
  -- Consentimientos: solo los fija el servidor (trigger de alta / set_marketing_consent).
  marketing_consent_at timestamptz,
  privacy_accepted_at timestamptz,
  privacy_policy_version text check (privacy_policy_version ~ '^[A-Za-z0-9._-]{1,32}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint privacy_version_requires_acceptance check (privacy_policy_version is null or privacy_accepted_at is not null)
);
create trigger profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

-- Crea el perfil al registrarse. La hora de aceptación de la política de privacidad
-- la pone el servidor (now()); del cliente solo se toma la marca `privacy_accepted`
-- y la versión de la política. Datos mal formados no rompen el alta: se ignoran.
create or replace function app_private.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_accepted boolean := coalesce(new.raw_user_meta_data ->> 'privacy_accepted', '') = 'true';
  v_version text := new.raw_user_meta_data ->> 'privacy_policy_version';
begin
  if not v_accepted or v_version is null or v_version !~ '^[A-Za-z0-9._-]{1,32}$' then
    v_version := null;
  end if;
  insert into public.profiles (id, privacy_accepted_at, privacy_policy_version)
  values (new.id, case when v_accepted then now() end, v_version)
  on conflict (id) do nothing;
  return new;
end $$;

-- Consentimiento comercial: el usuario lo da o lo retira; la hora la pone el servidor.
create or replace function public.set_marketing_consent(p_granted boolean) returns void
language sql volatile security definer set search_path = public as $$
  update public.profiles
     set marketing_consent_at = case when p_granted then now() end
   where id = auth.uid()
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function app_private.handle_new_user();

-- ---------------------------------------------------------------------
-- Expedientes (servicios profesionales) y acceso del profesional
-- ---------------------------------------------------------------------
create table public.cases (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete restrict,
  service_id text not null check (length(service_id) <= 60),
  title text not null check (length(title) between 1 and 200),
  status text not null default 'requested' check (status in ('requested', 'quoted', 'accepted', 'in_progress', 'waiting_client', 'closed', 'cancelled')),
  assigned_to uuid references public.staff (user_id),
  quoted_amount numeric(12, 2),
  engagement_signed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cases_client_idx on public.cases (client_id);
create index cases_assigned_idx on public.cases (assigned_to) where status not in ('closed', 'cancelled');
create trigger cases_updated before update on public.cases for each row execute function public.set_updated_at();

/** ¿Puede el usuario actual ver los datos de este cliente? */
create or replace function app_private.can_access_client(p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_client = auth.uid()
      or app_private.is_admin()
      or (app_private.aal2() and app_private.staff_role() = 'professional' and exists (
            select 1 from public.cases c
             where c.client_id = p_client and c.assigned_to = auth.uid()
               and c.status not in ('closed', 'cancelled')))
$$;

/** ¿Es el usuario actual personal activo, con MFA, asignado a este expediente abierto? */
create or replace function app_private.is_assigned_staff(p_case uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app_private.aal2()
     and app_private.staff_role() is not null
     and exists (
           select 1 from public.cases c
            where c.id = p_case and c.assigned_to = auth.uid()
              and c.status not in ('closed', 'cancelled'))
$$;

create table public.case_messages (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  author_id uuid not null references auth.users (id),
  body text not null check (length(body) between 1 and 10000),
  created_at timestamptz not null default now()
);
create index case_messages_case_idx on public.case_messages (case_id, created_at);

-- ---------------------------------------------------------------------
-- Documentos, facturas y trazabilidad de correcciones
-- ---------------------------------------------------------------------
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  storage_path text not null unique check (length(storage_path) <= 512),
  original_name text not null check (length(original_name) between 1 and 255),
  mime_type text not null check (length(mime_type) <= 127),
  size_bytes int not null check (size_bytes > 0 and size_bytes <= 20 * 1024 * 1024),
  sha256 text not null check (length(sha256) <= 128),
  status text not null default 'uploaded' check (status in ('uploaded', 'quarantined', 'processing', 'extracted', 'needs_review', 'confirmed', 'rejected', 'error')),
  extraction jsonb,
  extraction_model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, sha256),
  -- Destino de las claves foráneas compuestas: impide enlazar documentos de otro titular.
  unique (owner_id, id),
  -- La ruta siempre cuelga de la carpeta del titular (misma regla que el bucket).
  constraint documents_path_in_owner_folder check (storage_path like owner_id::text || '/_%' and storage_path not like '%..%')
);
create trigger documents_updated before update on public.documents for each row execute function public.set_updated_at();

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  direction text not null check (direction in ('issued', 'received')),
  document_id uuid,
  series text check (length(series) <= 20),
  number text check (length(number) <= 60),
  issue_date date not null,
  counterparty_name text check (length(counterparty_name) <= 200),
  counterparty_tax_id text check (length(counterparty_tax_id) <= 20),
  concept text check (length(concept) <= 500),
  -- Importes en céntimos de euro para evitar coma flotante.
  base_cents bigint not null,
  vat_rate numeric(5, 2) not null default 21,
  vat_cents bigint not null default 0,
  withholding_rate numeric(5, 2) not null default 0,
  withholding_cents bigint not null default 0,
  total_cents bigint not null,
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  vat_breakdown jsonb check (pg_column_size(vat_breakdown) <= 4096),
  category text check (length(category) <= 60),
  deductibility text not null default 'pending_review' check (deductibility in ('pending_review', 'deductible', 'partial', 'not_deductible', 'not_applicable')),
  deductible_share numeric(5, 2),
  is_rectifying boolean not null default false,
  rectifies_invoice_id uuid,
  payment_status text not null default 'unknown' check (payment_status in ('unknown', 'pending', 'paid')),
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'void')),
  field_confidence jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint invoices_total_consistent check (total_cents = base_cents + vat_cents - withholding_cents or vat_breakdown is not null),
  unique (owner_id, id),
  -- Claves foráneas compuestas con owner_id: solo se enlaza lo del mismo titular
  -- (las comprobaciones de FK ignoran RLS; sin owner_id se podría enlazar lo ajeno).
  constraint invoices_document_same_owner foreign key (owner_id, document_id)
    references public.documents (owner_id, id) on delete set null (document_id),
  constraint invoices_rectifies_same_owner foreign key (owner_id, rectifies_invoice_id)
    references public.invoices (owner_id, id)
);
create index invoices_owner_date_idx on public.invoices (owner_id, issue_date);
create index invoices_document_idx on public.invoices (document_id) where document_id is not null;
-- Detección de duplicados: mismo emisor, número y fecha.
create unique index invoices_dedupe_idx on public.invoices (owner_id, direction, coalesce(counterparty_tax_id, ''), coalesce(series, ''), number, issue_date) where number is not null and status <> 'void';
create trigger invoices_updated before update on public.invoices for each row execute function public.set_updated_at();

create table public.invoice_corrections (
  id bigint generated always as identity primary key,
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  field text not null,
  old_value jsonb,
  new_value jsonb,
  source text not null check (source in ('user', 'professional', 'extraction')),
  changed_by uuid references auth.users (id),
  changed_at timestamptz not null default now()
);
create index invoice_corrections_invoice_idx on public.invoice_corrections (invoice_id, changed_at);

-- Ciclo de vida de una factura para el cliente (roles anon/authenticated):
--   borrador → borrador | confirmada;  confirmada → anulada (sin tocar nada más);  anulada: definitiva.
-- El servidor (service_role) y las acciones de FK no pasan por esta regla, pero quedan en la traza.
create or replace function app_private.invoices_guard() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if old.status = 'draft' and new.status in ('draft', 'confirmed') then return new; end if;
  if old.status = 'confirmed' and new.status = 'void'
     and (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at') then
    return new;
  end if;
  raise exception 'invoice %: transition % -> % not allowed (confirmed invoices can only be voided)', old.id, old.status, new.status
    using errcode = '42501';
end $$;
create trigger invoices_guard before update on public.invoices for each row execute function app_private.invoices_guard();

-- Traza de correcciones: la escribe el servidor tras cada cambio; el origen se deduce
-- de la identidad firmada (JWT), nunca de lo que envía el cliente.
create or replace function app_private.invoices_log_corrections() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_source text;
begin
  v_source := case
    when v_uid is not null and v_uid = new.owner_id then 'user'
    when v_uid is not null and exists (select 1 from public.staff s where s.user_id = v_uid) then 'professional'
    else 'extraction' -- procesos del servidor sin usuario (service_role, OCR/IA)
  end;
  insert into public.invoice_corrections (invoice_id, field, old_value, new_value, source, changed_by)
  select new.id, n.key, o.value, n.value, v_source, v_uid
    from jsonb_each(to_jsonb(new)) n
    join jsonb_each(to_jsonb(old)) o using (key)
   where n.key not in ('id', 'created_at', 'updated_at', 'field_confidence')
     and n.value is distinct from o.value;
  return null;
end $$;
create trigger invoices_log_corrections after update on public.invoices for each row execute function app_private.invoices_log_corrections();

-- ---------------------------------------------------------------------
-- Simulaciones guardadas y borradores de modelos
-- ---------------------------------------------------------------------
create table public.simulations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  tool_id text not null check (length(tool_id) <= 60),
  input jsonb not null check (pg_column_size(input) <= 65536),
  result jsonb not null check (pg_column_size(result) <= 262144),
  calculation_id text not null check (length(calculation_id) <= 100),
  ruleset_version text not null check (length(ruleset_version) <= 40),
  title text check (length(title) <= 200),
  created_at timestamptz not null default now()
);

create table public.tax_filings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  model text not null check (model in ('130', '303', '390', '111', '115', '180', '190', '347', '349', '100')),
  fiscal_year int not null,
  period text not null check (length(period) <= 10),
  -- Simulación → borrador → revisada → autorizada → presentada → justificante recibido
  status text not null default 'draft' check (status in ('simulation', 'draft', 'reviewed', 'authorized', 'filed', 'receipt_received')),
  calculation jsonb not null check (pg_column_size(calculation) <= 262144),
  ruleset_version text not null check (length(ruleset_version) <= 40),
  reviewed_by uuid references public.staff (user_id),
  reviewed_at timestamptz,
  authorized_at timestamptz,
  filed_at timestamptz,
  receipt_csv text,
  receipt_document_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, model, fiscal_year, period),
  -- Nunca "presentada" sin justificante de la Administración.
  constraint filed_requires_receipt check (status not in ('filed', 'receipt_received') or (receipt_csv is not null and filed_at is not null)),
  constraint authorized_requires_review check (status not in ('authorized', 'filed', 'receipt_received') or authorized_at is not null),
  constraint filings_receipt_same_owner foreign key (owner_id, receipt_document_id)
    references public.documents (owner_id, id)
);
create trigger tax_filings_updated before update on public.tax_filings for each row execute function public.set_updated_at();
create index tax_filings_receipt_idx on public.tax_filings (receipt_document_id) where receipt_document_id is not null;

/** ¿El documento es prueba fiscal? (respalda una factura no borrador o es justificante de una declaración) */
create or replace function app_private.document_is_evidence(p_doc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.invoices i where i.document_id = p_doc and i.status <> 'draft')
      or exists (select 1 from public.tax_filings f where f.receipt_document_id = p_doc)
$$;

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  due_date date not null,
  title text not null check (length(title) between 1 and 200),
  channel text not null default 'email' check (channel in ('email', 'push')),
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Suscripciones (solo escribe el webhook de Stripe con service_role)
-- ---------------------------------------------------------------------
create table public.subscriptions (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'digital', 'pro', 'profesional')),
  status text not null default 'active' check (status in ('active', 'trialing', 'past_due', 'canceled', 'incomplete', 'unpaid')),
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);
create trigger subscriptions_updated before update on public.subscriptions for each row execute function public.set_updated_at();

create table public.usage_counters (
  user_id uuid not null references public.profiles (id) on delete cascade,
  period text not null, -- AAAA-MM
  metric text not null check (metric in ('ocr_docs', 'assistant_messages', 'mcp_calls', 'ai_cost_millicents')),
  value bigint not null default 0,
  primary key (user_id, period, metric)
);

-- Ledger idempotente de webhooks de Stripe (reutilizado de patrimonIA, migración 20260831120000).
create table public.stripe_webhook_events (
  event_id text primary key,
  type text not null,
  stripe_created_at timestamptz,
  received_at timestamptz not null default now(),
  status text not null default 'received' check (status in ('received', 'processing', 'processed', 'failed')),
  attempts integer not null default 0,
  processed_at timestamptz,
  last_error text,
  related_customer_id text,
  related_subscription_id text,
  updated_at timestamptz not null default now()
);
create trigger stripe_webhook_events_updated before update on public.stripe_webhook_events for each row execute function public.set_updated_at();

create or replace function public.claim_stripe_event(p_event_id text, p_type text, p_stripe_created_at timestamptz, p_customer_id text, p_subscription_id text)
returns text language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  insert into public.stripe_webhook_events (event_id, type, stripe_created_at, related_customer_id, related_subscription_id)
  values (p_event_id, p_type, p_stripe_created_at, p_customer_id, p_subscription_id)
  on conflict (event_id) do nothing;
  update public.stripe_webhook_events set status = 'processing', attempts = attempts + 1
   where event_id = p_event_id
     and (status in ('received', 'failed') or (status = 'processing' and updated_at < now() - interval '15 minutes'));
  if found then return 'process'; end if;
  select status into v_status from public.stripe_webhook_events where event_id = p_event_id;
  if v_status = 'processed' then return 'already_processed'; end if;
  return 'in_progress';
end $$;
revoke all on function public.claim_stripe_event(text, text, timestamptz, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Integraciones de IA y API: conexiones OAuth (MCP) y claves de API
-- ---------------------------------------------------------------------
create table public.ai_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  client_id text not null,
  client_name text not null,
  scopes text[] not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index ai_connections_user_idx on public.ai_connections (user_id) where revoked_at is null;

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  prefix text not null unique,       -- parte visible: cdr_live_abcd
  key_hash text not null,            -- SHA-256 del secreto; el secreto no se guarda
  scopes text[] not null default '{calculators:use}',
  environment text not null default 'sandbox' check (environment in ('sandbox', 'live')),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index api_keys_user_idx on public.api_keys (user_id);

-- El cliente solo puede revocar (fijar revoked_at una vez, con la hora del servidor).
-- Refuerza el GRANT por columna: aunque alguien amplíe privilegios, nada más cambia.
create or replace function app_private.revoke_only_guard() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if old.revoked_at is not null or new.revoked_at is null
     or (to_jsonb(new) - 'revoked_at') is distinct from (to_jsonb(old) - 'revoked_at') then
    raise exception '%: clients may only revoke, once', tg_table_name using errcode = '42501';
  end if;
  new.revoked_at := now();
  return new;
end $$;
create trigger ai_connections_revoke_only before update on public.ai_connections for each row execute function app_private.revoke_only_guard();
create trigger api_keys_revoke_only before update on public.api_keys for each row execute function app_private.revoke_only_guard();

-- ---------------------------------------------------------------------
-- Vigilancia normativa (panel interno)
-- ---------------------------------------------------------------------
create table public.regulatory_changes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source_url text not null,
  source text not null check (source in ('boe', 'aeat', 'seguridad_social', 'dgt', 'autonomica', 'ue', 'prensa', 'otro')),
  norm_status text not null check (norm_status in ('propuesta', 'anteproyecto', 'proyecto', 'publicada_pendiente_convalidacion', 'vigente', 'derogada')),
  published_at date,
  effective_from date,
  summary text,
  affected_rules text[] not null default '{}',
  review_status text not null default 'detected' check (review_status in ('detected', 'analyzing', 'rule_change_proposed', 'tested', 'approved', 'deployed', 'discarded')),
  reviewed_by uuid references public.staff (user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger regulatory_changes_updated before update on public.regulatory_changes for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Auditoría (solo inserción; nadie actualiza ni borra)
-- ---------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_kind text not null check (actor_kind in ('user', 'staff', 'system', 'ai_connection', 'api_key')),
  action text not null,
  subject_table text,
  subject_id text,
  client_id uuid,
  -- Nunca importes ni datos fiscales: solo metadatos.
  meta jsonb not null default '{}'
);
create index audit_log_client_idx on public.audit_log (client_id, at desc);

-- Solo inserción, también para service_role y el propietario: cualquier UPDATE,
-- DELETE o TRUNCATE falla. Una purga por retención exigirá una migración explícita.
create or replace function app_private.audit_log_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_log is append-only (% not allowed)', tg_op using errcode = '42501';
end $$;
create trigger audit_log_append_only before update or delete or truncate on public.audit_log
  for each statement execute function app_private.audit_log_append_only();

-- =====================================================================
-- RLS
-- =====================================================================
alter table public.staff enable row level security;
alter table public.profiles enable row level security;
alter table public.cases enable row level security;
alter table public.case_messages enable row level security;
alter table public.documents enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_corrections enable row level security;
alter table public.simulations enable row level security;
alter table public.tax_filings enable row level security;
alter table public.reminders enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_counters enable row level security;
alter table public.stripe_webhook_events enable row level security;
alter table public.ai_connections enable row level security;
alter table public.api_keys enable row level security;
alter table public.regulatory_changes enable row level security;
alter table public.audit_log enable row level security;

-- staff: cada miembro se ve a sí mismo; admins con MFA ven a todos.
create policy staff_self on public.staff for select to authenticated using (user_id = auth.uid() or app_private.is_admin());

-- profiles
create policy profiles_select on public.profiles for select to authenticated using (app_private.can_access_client(id));
create policy profiles_update_own on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Tablas del cliente: lectura por titular o profesional asignado; escritura solo titular.
create policy documents_select on public.documents for select to authenticated using (app_private.can_access_client(owner_id));
create policy documents_insert on public.documents for insert to authenticated with check (owner_id = auth.uid());
create policy documents_update on public.documents for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- Un documento con valor probatorio no se borra (si no, la FK dejaría la factura confirmada sin soporte).
create policy documents_delete on public.documents for delete to authenticated
  using (owner_id = auth.uid() and not app_private.document_is_evidence(id));

create policy invoices_select on public.invoices for select to authenticated using (app_private.can_access_client(owner_id));
create policy invoices_insert on public.invoices for insert to authenticated with check (owner_id = auth.uid() and status in ('draft', 'confirmed'));
-- Borradores editables; confirmadas solo pasan a anuladas (lo vigila invoices_guard); anuladas, nunca.
create policy invoices_update on public.invoices for update to authenticated
  using (owner_id = auth.uid() and status in ('draft', 'confirmed'))
  with check (owner_id = auth.uid() and status in ('draft', 'confirmed', 'void'));
create policy invoices_delete on public.invoices for delete to authenticated using (owner_id = auth.uid() and status = 'draft');

-- Correcciones: solo lectura para el cliente; las escribe el trigger invoices_log_corrections.
create policy corrections_select on public.invoice_corrections for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id and app_private.can_access_client(i.owner_id)));

create policy simulations_own on public.simulations for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy reminders_own on public.reminders for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- tax_filings: el cliente crea borradores; los estados posteriores los fija el servidor.
create policy filings_select on public.tax_filings for select to authenticated using (app_private.can_access_client(owner_id));
create policy filings_insert_draft on public.tax_filings for insert to authenticated with check (owner_id = auth.uid() and status in ('simulation', 'draft'));
create policy filings_update_draft on public.tax_filings for update to authenticated
  using (owner_id = auth.uid() and status in ('simulation', 'draft')) with check (owner_id = auth.uid() and status in ('simulation', 'draft'));

create policy subscriptions_select on public.subscriptions for select to authenticated using (user_id = auth.uid() or app_private.is_admin());
create policy usage_select on public.usage_counters for select to authenticated using (user_id = auth.uid() or app_private.is_admin());

-- Expedientes y mensajes: el cliente siempre ve los suyos; el personal solo si está
-- activo, con MFA y asignado a un expediente abierto (app_private.is_assigned_staff).
create policy cases_select on public.cases for select to authenticated
  using (client_id = auth.uid() or app_private.is_admin() or (assigned_to = auth.uid() and app_private.is_assigned_staff(id)));
create policy cases_insert_client on public.cases for insert to authenticated with check (client_id = auth.uid() and status = 'requested' and assigned_to is null);
create policy messages_select on public.case_messages for select to authenticated
  using (app_private.is_assigned_staff(case_id)
      or exists (select 1 from public.cases c where c.id = case_id and (c.client_id = auth.uid() or app_private.is_admin())));
create policy messages_insert on public.case_messages for insert to authenticated
  with check (author_id = auth.uid() and (
    app_private.is_assigned_staff(case_id)
    or exists (select 1 from public.cases c where c.id = case_id and c.client_id = auth.uid() and c.status not in ('closed', 'cancelled'))));

-- Claves y conexiones: el titular las ve y solo puede revocarlas (GRANT por columna + revoke_only_guard).
create policy ai_connections_own on public.ai_connections for select to authenticated using (user_id = auth.uid());
create policy ai_connections_revoke on public.ai_connections for update to authenticated
  using (user_id = auth.uid() and revoked_at is null) with check (user_id = auth.uid() and revoked_at is not null);
create policy api_keys_own on public.api_keys for select to authenticated using (user_id = auth.uid());
create policy api_keys_revoke on public.api_keys for update to authenticated
  using (user_id = auth.uid() and revoked_at is null) with check (user_id = auth.uid() and revoked_at is not null);

create policy regulatory_staff on public.regulatory_changes for select to authenticated using (app_private.aal2() and app_private.staff_role() is not null);
create policy regulatory_admin_write on public.regulatory_changes for all to authenticated using (app_private.is_admin()) with check (app_private.is_admin());

create policy audit_own on public.audit_log for select to authenticated using (client_id = auth.uid() or app_private.is_admin());
-- stripe_webhook_events: sin políticas (solo service_role).

-- =====================================================================
-- GRANTs explícitos
-- Supabase concede por defecto ALL sobre todo lo nuevo de "public" a anon y
-- authenticated: primero se revoca todo y después se concede lo mínimo. Los
-- GRANT por columna solo funcionan si no hay privilegio a nivel de tabla.
-- Columnas reservadas al servidor (sin GRANT al cliente): consentimientos del
-- perfil; precio/encargo/asignación/estado de expedientes; estado, extracción y
-- ruta de documentos; field_confidence de facturas; revisión, autorización,
-- presentación y justificante de declaraciones; todo salvo revoked_at en claves.
-- =====================================================================
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema app_private from public, anon, authenticated;

grant usage on schema public to authenticated;
grant usage on schema app_private to authenticated;
-- Solo las funciones que usan las políticas; las de trigger no necesitan EXECUTE.
grant execute on function app_private.aal2(), app_private.staff_role(), app_private.is_admin(),
  app_private.can_access_client(uuid), app_private.is_assigned_staff(uuid), app_private.document_is_evidence(uuid) to authenticated;
grant execute on function public.set_marketing_consent(boolean) to authenticated;

grant select on public.staff, public.subscriptions, public.usage_counters, public.audit_log, public.invoice_corrections to authenticated;
grant select, insert, update, delete on public.simulations, public.regulatory_changes to authenticated;

grant select on public.profiles to authenticated;
grant update (full_name, tax_id, region, entity_type, activity_description, iae_code, activity_start_date, irpf_regime,
  vat_regime, flat_rate_until, has_employees, rents_premises, intra_eu, birth_year, descendants_ages, onboarding_step)
  on public.profiles to authenticated;

grant select, delete on public.documents to authenticated;
grant insert (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) on public.documents to authenticated;
grant update (original_name) on public.documents to authenticated;

grant select, delete on public.invoices to authenticated;
grant insert (owner_id, direction, document_id, series, number, issue_date, counterparty_name, counterparty_tax_id, concept,
  base_cents, vat_rate, vat_cents, withholding_rate, withholding_cents, total_cents, currency, vat_breakdown, category,
  deductibility, deductible_share, is_rectifying, rectifies_invoice_id, payment_status, status) on public.invoices to authenticated;
grant update (direction, document_id, series, number, issue_date, counterparty_name, counterparty_tax_id, concept,
  base_cents, vat_rate, vat_cents, withholding_rate, withholding_cents, total_cents, currency, vat_breakdown, category,
  deductibility, deductible_share, is_rectifying, rectifies_invoice_id, payment_status, status) on public.invoices to authenticated;

grant select, delete on public.reminders to authenticated;
grant insert (owner_id, due_date, title, channel) on public.reminders to authenticated;
grant update (due_date, title, channel) on public.reminders to authenticated;

grant select on public.cases to authenticated;
grant insert (client_id, service_id, title) on public.cases to authenticated;
grant select on public.case_messages to authenticated;
grant insert (case_id, author_id, body) on public.case_messages to authenticated;

grant select on public.tax_filings to authenticated;
grant insert (owner_id, model, fiscal_year, period, status, calculation, ruleset_version) on public.tax_filings to authenticated;
grant update (status, calculation, ruleset_version) on public.tax_filings to authenticated;

grant select on public.ai_connections, public.api_keys to authenticated;
grant update (revoked_at) on public.ai_connections, public.api_keys to authenticated;

grant all on all tables in schema public to service_role;
grant execute on function public.claim_stripe_event(text, text, timestamptz, text, text) to service_role;
-- audit_log: solo inserción también para el servidor (además del trigger audit_log_append_only).
revoke update, delete, truncate on public.audit_log from service_role;

-- =====================================================================
-- Storage: bucket privado de documentos. Ruta obligatoria: <user_id>/<uuid>.<ext>
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'text/csv', 'application/xml', 'text/xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

-- Titular de un objeto: la primera carpeta, solo si es un uuid (si no, null y nadie accede).
-- Evita que un objeto como 'tmp/x.pdf' haga fallar el cast ::uuid y rompa todos los listados.
create or replace function app_private.storage_owner(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when (storage.foldername(p_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then ((storage.foldername(p_name))[1])::uuid end
$$;

-- ¿El archivo respalda un documento con valor probatorio? (ver app_private.document_is_evidence)
create or replace function app_private.storage_object_is_evidence(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.documents d where d.storage_path = p_name and app_private.document_is_evidence(d.id))
$$;

revoke all on function app_private.storage_owner(text), app_private.storage_object_is_evidence(text) from public, anon, authenticated;
grant execute on function app_private.storage_owner(text), app_private.storage_object_is_evidence(text) to authenticated;

create policy documents_bucket_select on storage.objects for select to authenticated
  using (bucket_id = 'documents' and app_private.storage_owner(name) is not null
         and app_private.can_access_client(app_private.storage_owner(name)));
create policy documents_bucket_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy documents_bucket_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text
         and not app_private.storage_object_is_evidence(name));
