-- =====================================================================
-- 1. Segundo factor obligatorio en la BASE DE DATOS para quien lo tiene activado
--
-- Hasta ahora el TOTP de un cliente solo se exigía en el navegador (el login llevaba a /acceso/mfa/). Quien tuviera
-- la contraseña y llamara a la API de Supabase directamente se quedaba en aal1 y leía todo. Esta migración añade una
-- política RESTRICTIVA (se combina con AND con las demás) a todas las tablas de cliente: si el usuario tiene un
-- factor verificado en auth.mfa_factors, solo opera con un JWT aal2.
-- No toca public.staff: la guarda de /admin necesita leer la propia fila con aal1 para saber a qué desafío mandar.
-- =====================================================================
create or replace function app_private.mfa_ok() returns boolean
language sql stable security definer set search_path = public, auth, pg_temp as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;
revoke all on function app_private.mfa_ok() from public, anon, authenticated;
grant execute on function app_private.mfa_ok() to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['profiles', 'cases', 'case_messages', 'documents', 'invoices', 'invoice_corrections', 'simulations',
                           'tax_filings', 'reminders', 'subscriptions', 'usage_counters', 'ai_connections', 'api_keys',
                           'regulatory_changes', 'audit_log']
  loop
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()))', t);
  end loop;
end $$;

-- Documentos (bucket privado): mismo requisito.
create policy documents_bucket_mfa on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'documents' or (select app_private.mfa_ok()))
  with check (bucket_id <> 'documents' or (select app_private.mfa_ok()));

-- =====================================================================
-- 2. Contraseña de emergencia del backoffice: límite de intentos (solo service_role)
-- Se reserva un intento ANTES de comparar la contraseña (así dos peticiones en paralelo no pasan del límite) y se
-- borran los intentos del usuario al acertar. Nada de esto es accesible para anon ni authenticated.
-- =====================================================================
create table public.admin_backup_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  at timestamptz not null default now()
);
create index admin_backup_attempts_user_idx on public.admin_backup_attempts (user_id, at desc);
alter table public.admin_backup_attempts enable row level security;
revoke all on public.admin_backup_attempts from anon, authenticated;
grant select, insert, delete on public.admin_backup_attempts to service_role;

-- true = intento reservado (se puede comparar); false = bloqueado (≥ 5 intentos en 15 min).
create or replace function public.admin_backup_reserve(p_user uuid) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_n integer;
begin
  perform app_private.require_service_role();
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  delete from public.admin_backup_attempts where at < now() - interval '1 day';
  select count(*) into v_n from public.admin_backup_attempts where user_id = p_user and at > now() - interval '15 minutes';
  if v_n >= 5 then
    return false;
  end if;
  insert into public.admin_backup_attempts (user_id) values (p_user);
  return true;
end $$;

create or replace function public.admin_backup_clear(p_user uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  delete from public.admin_backup_attempts where user_id = p_user;
end $$;

revoke all on function public.admin_backup_reserve(uuid) from public, anon, authenticated;
revoke all on function public.admin_backup_clear(uuid) from public, anon, authenticated;
grant execute on function public.admin_backup_reserve(uuid) to service_role;
grant execute on function public.admin_backup_clear(uuid) to service_role;
