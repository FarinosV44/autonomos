-- =====================================================================
-- Lectura de tickets y facturas con IA (docs/DOCUMENT-AI.md)
--
-- 1. documents: estados de la bandeja (pendiente, procesando, pendiente de revisión, validado, incorporado, posible
--    duplicado, error, archivado) y columnas del resultado. La fila del documento ES el trabajo de lectura: su estado,
--    sus intentos y la hora de inicio permiten reanudar y reintentar. El usuario solo puede dar de alta el documento
--    (columnas de la migración core) y cambiarle el nombre; todo lo demás lo escribe el servidor con service_role tras
--    comprobar la sesión.
-- 2. document_claim / document_requeue: transición atómica a «procesando» con bloqueo de fila (un UPDATE con la
--    condición de estado: dos peticiones simultáneas no procesan el mismo documento); un documento atascado más de N
--    segundos se puede volver a reclamar.
-- 3. document_consume_ocr / document_refund_ocr: cupo ATÓMICO en usage_counters (métrica ocr_docs) por mes
--    («AAAA-MM») o de prueba («trial», plan Gratis). Solo service_role.
-- 4. document_rules: reglas del usuario «clasificar las facturas de este proveedor como …» (RLS por titular).
-- 5. document_usage: tokens y coste estimado por llamada al modelo (sin contenido). Solo lo lee administración.
-- 6. Segundo factor: la misma política restrictiva mfa_required que el resto de tablas de cliente (20261201000300).
-- =====================================================================

alter table public.documents drop constraint if exists documents_status_check;
alter table public.documents add constraint documents_status_check
  check (status in ('uploaded', 'quarantined', 'processing', 'extracted', 'needs_review', 'validated', 'confirmed', 'duplicate', 'rejected', 'error', 'archived'));

alter table public.documents
  add column doc_kind text check (doc_kind in ('factura', 'simplificada', 'rectificativa', 'abono', 'extranjera', 'otro')),
  add column issuer_name text check (length(issuer_name) <= 200),
  add column issuer_tax_id text check (length(issuer_tax_id) <= 20),
  add column doc_number text check (length(doc_number) <= 60),
  add column doc_date date,
  add column doc_total_cents bigint check (doc_total_cents between -10000000000 and 10000000000),
  add column currency text check (currency ~ '^[A-Z]{3}$'),
  add column confidence text check (confidence in ('high', 'medium', 'low')),
  add column validation jsonb check (pg_column_size(validation) <= 32768),
  add column quality jsonb check (pg_column_size(quality) <= 2048),
  add column pages smallint check (pages between 1 and 10),
  add column attempts smallint not null default 0 check (attempts between 0 and 50),
  add column processing_started_at timestamptz,
  add column processed_at timestamptz,
  add column last_error text check (last_error in ('quota_exceeded', 'model_unavailable', 'invalid_output', 'refusal', 'preprocess_failed', 'file_missing', 'disabled', 'too_many_attempts')),
  add column escalated boolean not null default false,
  add column duplicate_of uuid,
  add column suggested_category text check (length(suggested_category) <= 60),
  add column category_source text check (category_source in ('ia', 'regla')),
  add column final_category text check (length(final_category) <= 60),
  add column quota_counted_at timestamptz,
  add constraint documents_extraction_size check (pg_column_size(extraction) <= 65536),
  -- Un documento solo puede marcarse como duplicado de otro del MISMO titular.
  add constraint documents_duplicate_same_owner foreign key (owner_id, duplicate_of)
    references public.documents (owner_id, id) on delete set null (duplicate_of);

create index documents_owner_status_idx on public.documents (owner_id, status, created_at desc);
create index documents_owner_total_idx on public.documents (owner_id, doc_total_cents) where doc_total_cents is not null;
create index documents_owner_issuer_idx on public.documents (owner_id, issuer_tax_id) where issuer_tax_id is not null;
create index documents_duplicate_idx on public.documents (duplicate_of) where duplicate_of is not null;

-- ---------------------------------------------------------------------
-- Reclamar un documento para leerlo (solo service_role). Devuelve una fila si este proceso lo ha reclamado y ninguna
-- si ya lo está procesando otro, ya está leído o ha agotado los intentos. El UPDATE bloquea la fila: dos llamadas
-- simultáneas no pueden reclamarlo las dos (la segunda vuelve a evaluar la condición y ya no se cumple).
-- ---------------------------------------------------------------------
create or replace function public.document_claim(p_doc uuid, p_owner uuid, p_stale_seconds integer, p_max_attempts integer)
returns table (doc_id uuid, doc_path text, doc_mime text, doc_attempts smallint, doc_counted_at timestamptz)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  if p_doc is null or p_owner is null or p_stale_seconds is null or p_stale_seconds < 30 or p_max_attempts is null or p_max_attempts < 1 or p_max_attempts > 50 then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  return query
  update public.documents d
     set status = 'processing', attempts = d.attempts + 1, processing_started_at = now(), last_error = null
   where d.id = p_doc
     and d.owner_id = p_owner
     and d.attempts < p_max_attempts
     and (d.status = 'uploaded' or (d.status = 'processing' and d.processing_started_at < now() - make_interval(secs => p_stale_seconds)))
  returning d.id, d.storage_path, d.mime_type, d.attempts, d.quota_counted_at;
end $$;
revoke all on function public.document_claim(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.document_claim(uuid, uuid, integer, integer) to service_role;

-- Devuelve a «pendiente» un documento reclamado sin intentar la lectura (sin cupo, función apagada): el intento no cuenta.
create or replace function public.document_requeue(p_doc uuid, p_owner uuid, p_reason text) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_found boolean;
begin
  perform app_private.require_service_role();
  update public.documents d
     set status = 'uploaded', attempts = greatest(d.attempts - 1, 0), processing_started_at = null, last_error = p_reason
   where d.id = p_doc and d.owner_id = p_owner and d.status = 'processing'
  returning true into v_found;
  return coalesce(v_found, false);
end $$;
revoke all on function public.document_requeue(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.document_requeue(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- Cupo de lecturas (usage_counters, métrica ocr_docs). Periodo «AAAA-MM» (mes de Madrid, lo calcula el servidor) o
-- «trial» (prueba del plan Gratis, sin caducidad). Devuelve lo que queda tras consumir uno o -1 si ya no quedaba (y
-- entonces no consume). El INSERT ... ON CONFLICT ... WHERE bloquea la fila: no se supera el límite en paralelo.
-- ---------------------------------------------------------------------
create or replace function public.document_consume_ocr(p_user uuid, p_limit integer, p_period text) returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_value bigint;
begin
  perform app_private.require_service_role();
  if p_user is null or p_limit is null or p_limit < 0 or p_limit > 100000 or p_period is null or p_period !~ '^([0-9]{4}-[0-9]{2}|trial)$' then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  if p_limit = 0 then
    return -1;
  end if;
  insert into public.usage_counters as u (user_id, period, metric, value)
  values (p_user, p_period, 'ocr_docs', 1)
  on conflict (user_id, period, metric) do update set value = u.value + 1 where u.value < p_limit
  returning u.value into v_value;
  if v_value is null then
    return -1;
  end if;
  return (p_limit - v_value)::integer;
end $$;
revoke all on function public.document_consume_ocr(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.document_consume_ocr(uuid, integer, text) to service_role;

-- Devuelve la lectura reservada cuando no ha terminado bien (error del proveedor, salida no válida): nunca baja de cero.
create or replace function public.document_refund_ocr(p_user uuid, p_period text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  update public.usage_counters
     set value = greatest(value - 1, 0)
   where user_id = p_user and period = p_period and metric = 'ocr_docs';
end $$;
revoke all on function public.document_refund_ocr(uuid, text) from public, anon, authenticated;
grant execute on function public.document_refund_ocr(uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- Reglas de clasificación del usuario: «clasificar las facturas de este proveedor como …»
-- ---------------------------------------------------------------------
create table public.document_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  issuer_tax_id text not null check (issuer_tax_id ~ '^[0-9A-Z]{4,20}$'),
  issuer_name text check (length(issuer_name) <= 200),
  category text not null check (category in ('material', 'software', 'equipos', 'gestoria', 'alquiler', 'suministros', 'suministros_vivienda',
                                             'telefono', 'vehiculo', 'dietas', 'formacion', 'publicidad', 'cuota_autonomos', 'otros')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, issuer_tax_id)
);
create trigger document_rules_updated before update on public.document_rules for each row execute function public.set_updated_at();

-- Tope de reglas por usuario (evita llenar la tabla a mano con la API de datos).
create or replace function app_private.document_rules_below_cap(p_owner uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select count(*) < 500 from public.document_rules where owner_id = p_owner
$$;
revoke all on function app_private.document_rules_below_cap(uuid) from public, anon, authenticated;
grant execute on function app_private.document_rules_below_cap(uuid) to authenticated;

alter table public.document_rules enable row level security;
revoke all on public.document_rules from anon, authenticated;
create policy document_rules_select on public.document_rules for select to authenticated using (owner_id = auth.uid());
create policy document_rules_insert on public.document_rules for insert to authenticated
  with check (owner_id = auth.uid() and app_private.document_rules_below_cap(auth.uid()));
create policy document_rules_update on public.document_rules for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy document_rules_delete on public.document_rules for delete to authenticated using (owner_id = auth.uid());
grant select, delete on public.document_rules to authenticated;
grant insert (owner_id, issuer_tax_id, issuer_name, category) on public.document_rules to authenticated;
grant update (category, issuer_name) on public.document_rules to authenticated;
grant all on public.document_rules to service_role;

-- ---------------------------------------------------------------------
-- Consumo por llamada al modelo (tokens y coste estimado). Sin contenido del documento. Al borrar la cuenta o el
-- documento, la fila queda sin titular (coste agregado, sin datos personales).
-- ---------------------------------------------------------------------
create table public.document_usage (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete set null,
  document_id uuid references public.documents (id) on delete set null,
  model text not null check (length(model) between 1 and 80),
  effort text not null check (effort in ('low', 'medium', 'high')),
  attempt smallint not null check (attempt between 1 and 5),
  status text not null check (status in ('ok', 'invalid', 'refusal', 'error')),
  escalation_reason text check (length(escalation_reason) <= 40),
  http_status smallint check (http_status between 100 and 599),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  cache_read_input_tokens integer not null default 0 check (cache_read_input_tokens >= 0),
  cache_creation_input_tokens integer not null default 0 check (cache_creation_input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_micro_usd bigint not null default 0 check (cost_micro_usd >= 0),
  cost_micro_eur bigint not null default 0 check (cost_micro_eur >= 0),
  created_at timestamptz not null default now()
);
create index document_usage_created_idx on public.document_usage (created_at desc);
create index document_usage_user_idx on public.document_usage (user_id, created_at desc);
create index document_usage_document_idx on public.document_usage (document_id) where document_id is not null;

alter table public.document_usage enable row level security;
revoke all on public.document_usage from anon, authenticated;
create policy document_usage_admin_select on public.document_usage for select to authenticated using (app_private.is_admin());
grant select on public.document_usage to authenticated;
grant all on public.document_usage to service_role;

do $$
declare
  t text;
begin
  foreach t in array array['document_rules', 'document_usage']
  loop
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()))', t);
  end loop;
end $$;
