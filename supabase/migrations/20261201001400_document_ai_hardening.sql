-- =====================================================================
-- Lectura de documentos con IA: endurecimiento tras la revisión de seguridad (docs/DOCUMENT-AI.md)
--
-- 1. Solo el SERVIDOR da de alta documentos y sube archivos al bucket (tras comprobar el archivo por sus bytes): se
--    retira el INSERT del cliente en public.documents y la política INSERT del bucket. Los justificantes del modo
--    trimestre también pasan por el servidor.
-- 2. verified_at (solo servidor): el documento se ha comprobado al subirlo. Solo esos se pueden leer con IA
--    (document_claim lo exige) y su ruta debe ser <titular>/<uuid>.<ext>.
-- 3. lease_token: quien reclama un documento recibe un testigo; guardar, fallar o devolverlo exige ese testigo (un
--    proceso que se quedó atrás no pisa al que lo reclamó después).
-- 4. Tope DIARIO por usuario de llamadas al modelo y de coste estimado (usage_counters, en la base de datos).
-- 5. Aviso de la lectura con IA reconocido en servidor (profiles.document_ai_notice_accepted_at).
-- =====================================================================

drop policy if exists documents_insert on public.documents;
revoke insert (owner_id, storage_path, original_name, mime_type, size_bytes, sha256) on public.documents from authenticated;
revoke insert on public.documents from authenticated;
drop policy if exists documents_bucket_insert on storage.objects;

alter table public.documents
  add column verified_at timestamptz,
  add column lease_token uuid,
  add constraint documents_verified_path
    check (verified_at is null or storage_path ~ ('^' || owner_id::text || '/[0-9a-f-]{36}[.](pdf|jpg|png|webp|heic)$'));

-- ---------------------------------------------------------------------
-- Reclamar: solo documentos verificados por el servidor; devuelve el testigo de la reclamación.
-- ---------------------------------------------------------------------
drop function if exists public.document_claim(uuid, uuid, integer, integer);
create function public.document_claim(p_doc uuid, p_owner uuid, p_stale_seconds integer, p_max_attempts integer)
returns table (doc_id uuid, doc_path text, doc_mime text, doc_size integer, doc_attempts smallint, doc_lease uuid)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  if p_doc is null or p_owner is null or p_stale_seconds is null or p_stale_seconds < 30 or p_max_attempts is null or p_max_attempts < 1 or p_max_attempts > 50 then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  return query
  update public.documents d
     set status = 'processing', attempts = d.attempts + 1, processing_started_at = now(), last_error = null, lease_token = gen_random_uuid()
   where d.id = p_doc
     and d.owner_id = p_owner
     and d.verified_at is not null
     and d.attempts < p_max_attempts
     and (d.status = 'uploaded' or (d.status = 'processing' and d.processing_started_at < now() - make_interval(secs => p_stale_seconds)))
  returning d.id, d.storage_path, d.mime_type, d.size_bytes, d.attempts, d.lease_token;
end $$;
revoke all on function public.document_claim(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.document_claim(uuid, uuid, integer, integer) to service_role;

drop function if exists public.document_requeue(uuid, uuid, text);
create function public.document_requeue(p_doc uuid, p_owner uuid, p_lease uuid, p_reason text) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_found boolean;
begin
  perform app_private.require_service_role();
  update public.documents d
     set status = 'uploaded', attempts = greatest(d.attempts - 1, 0), processing_started_at = null, last_error = p_reason, lease_token = null
   where d.id = p_doc and d.owner_id = p_owner and d.status = 'processing' and d.lease_token = p_lease
  returning true into v_found;
  return coalesce(v_found, false);
end $$;
revoke all on function public.document_requeue(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.document_requeue(uuid, uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- Tope diario por usuario (día natural de Madrid): llamadas al modelo y coste estimado en micro-USD.
-- document_reserve_call reserva UNA llamada si quedan llamadas y el coste del día no ha llegado al tope (atómico: bloqueo
-- por usuario). document_add_cost suma el coste real de la llamada cuando termina.
-- ---------------------------------------------------------------------
alter table public.usage_counters drop constraint if exists usage_counters_metric_check;
alter table public.usage_counters add constraint usage_counters_metric_check
  check (metric in ('ocr_docs', 'assistant_messages', 'mcp_calls', 'ai_cost_millicents', 'ocr_calls', 'ocr_cost_micro_usd'));

create or replace function public.document_reserve_call(p_user uuid, p_max_calls integer, p_max_cost_micro_usd bigint) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_day constant text := to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD');
  v_cost bigint;
  v_calls bigint;
begin
  perform app_private.require_service_role();
  if p_user is null or p_max_calls is null or p_max_calls < 0 or p_max_calls > 100000 or p_max_cost_micro_usd is null or p_max_cost_micro_usd < 0 then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ocr-day:' || p_user::text, 0));
  select u.value into v_cost from public.usage_counters u where u.user_id = p_user and u.period = v_day and u.metric = 'ocr_cost_micro_usd';
  if coalesce(v_cost, 0) >= p_max_cost_micro_usd or p_max_calls = 0 then
    return false;
  end if;
  insert into public.usage_counters as u (user_id, period, metric, value)
  values (p_user, v_day, 'ocr_calls', 1)
  on conflict (user_id, period, metric) do update set value = u.value + 1 where u.value < p_max_calls
  returning u.value into v_calls;
  return v_calls is not null;
end $$;
revoke all on function public.document_reserve_call(uuid, integer, bigint) from public, anon, authenticated;
grant execute on function public.document_reserve_call(uuid, integer, bigint) to service_role;

create or replace function public.document_add_cost(p_user uuid, p_micro_usd bigint) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  if p_user is null or p_micro_usd is null or p_micro_usd <= 0 then
    return;
  end if;
  insert into public.usage_counters as u (user_id, period, metric, value)
  values (p_user, to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD'), 'ocr_cost_micro_usd', least(p_micro_usd, 100000000))
  on conflict (user_id, period, metric) do update set value = u.value + excluded.value;
end $$;
revoke all on function public.document_add_cost(uuid, bigint) from public, anon, authenticated;
grant execute on function public.document_add_cost(uuid, bigint) to service_role;

-- ---------------------------------------------------------------------
-- Aviso de la lectura con IA (Anthropic como encargado del tratamiento): reconocido en servidor, como el del asistente.
-- ---------------------------------------------------------------------
alter table public.profiles add column document_ai_notice_accepted_at timestamptz;

create or replace function public.accept_document_ai_notice() returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  if not app_private.mfa_ok() then
    return false;
  end if;
  update public.profiles
     set document_ai_notice_accepted_at = coalesce(document_ai_notice_accepted_at, now())
   where id = auth.uid();
  return found;
end $$;
revoke all on function public.accept_document_ai_notice() from public, anon;
grant execute on function public.accept_document_ai_notice() to authenticated;

-- Motivos de error nuevos (fichero que no supera la segunda comprobación, tope diario, aviso sin aceptar, fallo al guardar).
alter table public.documents drop constraint if exists documents_last_error_check;
alter table public.documents add constraint documents_last_error_check
  check (last_error in ('quota_exceeded', 'model_unavailable', 'invalid_output', 'refusal', 'preprocess_failed', 'file_missing', 'disabled',
                        'too_many_attempts', 'invalid_file', 'daily_limit', 'consent_required', 'save_failed'));
