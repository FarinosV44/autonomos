-- =====================================================================
-- Backoffice interno (/admin)
--
-- Quién es administrador: NO se crea una tabla nueva. Se reutiliza public.staff
-- (role = 'admin', active = true), que ya está protegida: el cliente solo puede
-- LEERLA (staff_self: su propia fila o, si es admin con MFA, todas) y no tiene
-- INSERT, UPDATE ni DELETE, así que nadie puede concederse el rol a sí mismo.
-- El alta de un admin la hace el titular con service_role o desde el panel SQL
-- (docs/ADMIN.md).
--
-- Lo que añade esta migración:
--  * admin_audit_log: registro de accesos y acciones del backoffice (solo inserción).
--  * Funciones de lectura transversal (resumen, usuarios, suscripciones) que SOLO
--    puede ejecutar service_role. El servidor las llama únicamente después de
--    comprobar que quien pide es admin (src/server/admin/guard.ts). Ni anon ni
--    authenticated pueden ejecutarlas, ni siquiera un admin con MFA desde el cliente.
--
-- Principio de mínimo dato: ninguna función devuelve NIF, importes de facturas,
-- contrapartes ni conceptos. Solo metadatos de cuenta y contadores.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Registro de accesos del backoffice (solo inserción, sin políticas de cliente)
-- ---------------------------------------------------------------------
create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  -- Sin clave foránea: el registro sobrevive aunque se borre la cuenta del admin.
  admin_id uuid not null,
  admin_email text check (length(admin_email) <= 320),
  action text not null check (action ~ '^[a-z][a-z0-9_.]{0,59}$'),
  path text check (length(path) <= 200),
  target_id text check (length(target_id) <= 80),
  -- Solo metadatos (filtros usados, nº de filas). Nunca datos fiscales.
  meta jsonb not null default '{}' check (pg_column_size(meta) <= 2048)
);
create index admin_audit_log_at_idx on public.admin_audit_log (at desc, id desc);
create index admin_audit_log_admin_idx on public.admin_audit_log (admin_id, at desc);

create or replace function app_private.admin_audit_log_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'admin_audit_log is append-only (% not allowed)', tg_op using errcode = '42501';
end $$;
create trigger admin_audit_log_append_only before update or delete or truncate on public.admin_audit_log
  for each statement execute function app_private.admin_audit_log_append_only();

alter table public.admin_audit_log enable row level security;
-- Sin políticas: denegado para anon y authenticated. Solo service_role (que salta RLS).
revoke all on public.admin_audit_log from anon, authenticated;
grant select, insert on public.admin_audit_log to service_role;
revoke update, delete, truncate on public.admin_audit_log from service_role;

-- ---------------------------------------------------------------------
-- Lecturas transversales: solo service_role
-- ---------------------------------------------------------------------
-- Defensa en profundidad: además del REVOKE, la función exige el rol del JWT.
create or replace function app_private.require_service_role() returns void
language plpgsql stable as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end $$;
revoke all on function app_private.require_service_role() from public, anon, authenticated;

-- Resumen: contadores agregados, sin filas individuales.
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  perform app_private.require_service_role();
  select jsonb_build_object(
    'users_total', (select count(*) from public.profiles),
    'signups_7d', (select count(*) from public.profiles where created_at >= now() - interval '7 days'),
    'signups_30d', (select count(*) from public.profiles where created_at >= now() - interval '30 days'),
    -- Plan efectivo: solo cuenta el de pago si la suscripción está al corriente.
    'users_by_plan', coalesce((
      select jsonb_object_agg(plan, n) from (
        select case when s.status in ('active', 'trialing') then s.plan else 'free' end as plan, count(*) as n
        from public.profiles p left join public.subscriptions s on s.user_id = p.id
        group by 1
      ) t), '{}'::jsonb),
    'subscriptions_by_status', coalesce((
      select jsonb_agg(jsonb_build_object('plan', plan, 'status', status, 'n', n)) from (
        select plan, status, count(*) as n from public.subscriptions group by 1, 2
      ) t), '[]'::jsonb),
    'invoices_total', (select count(*) from public.invoices),
    'invoices_confirmed', (select count(*) from public.invoices where status = 'confirmed'),
    'documents_total', (select count(*) from public.documents)
  ) into v;
  return v;
end $$;

-- Usuarios: búsqueda por correo/nombre/uuid, filtro por plan efectivo y paginación por clave
-- (created_at, id) sin OFFSET. La clave de continuación se devuelve tal cual (microsegundos).
create or replace function public.admin_list_users(
  p_search text default null,
  p_plan text default null,
  p_after_created timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 50
) returns table (
  id uuid, email text, full_name text, created_at timestamptz, last_sign_in_at timestamptz,
  plan text, status text, invoices bigint
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_search text := nullif(lower(left(trim(coalesce(p_search, '')), 100)), '');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 201);
begin
  perform app_private.require_service_role();
  if p_plan is not null and p_plan not in ('free', 'digital', 'pro', 'profesional') then
    raise exception 'plan no válido';
  end if;
  return query
  with page as (
    select p.id, u.email::text as email, p.full_name, p.created_at, u.last_sign_in_at,
           case when s.status in ('active', 'trialing') then s.plan else 'free' end as plan,
           coalesce(s.status, 'none') as status
    from public.profiles p
    left join auth.users u on u.id = p.id
    left join public.subscriptions s on s.user_id = p.id
    where (v_search is null
           or position(v_search in lower(coalesce(u.email, ''))) > 0
           or position(v_search in lower(coalesce(p.full_name, ''))) > 0
           or p.id::text = v_search)
      and (p_plan is null or (case when s.status in ('active', 'trialing') then s.plan else 'free' end) = p_plan)
      and (p_after_created is null or (p.created_at, p.id) < (p_after_created, coalesce(p_after_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by p.created_at desc, p.id desc
    limit v_limit
  )
  select g.id, g.email, g.full_name, g.created_at, g.last_sign_in_at, g.plan, g.status,
         (select count(*) from public.invoices i where i.owner_id = g.id)
  from page g
  order by g.created_at desc, g.id desc;
end $$;

-- Ficha de un usuario: metadatos de cuenta y contadores. Sin datos fiscales (NIF, importes, contrapartes).
create or replace function public.admin_user_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  perform app_private.require_service_role();
  select jsonb_build_object(
    'id', p.id,
    'email', u.email,
    'email_confirmed_at', u.email_confirmed_at,
    'last_sign_in_at', u.last_sign_in_at,
    'created_at', p.created_at,
    'full_name', p.full_name,
    'entity_type', p.entity_type,
    'region', p.region,
    'onboarding_step', p.onboarding_step,
    'marketing_consent_at', p.marketing_consent_at,
    'privacy_accepted_at', p.privacy_accepted_at,
    'privacy_policy_version', p.privacy_policy_version,
    'subscription', (
      select jsonb_build_object('plan', s.plan, 'status', s.status, 'current_period_end', s.current_period_end,
                                'cancel_at_period_end', s.cancel_at_period_end, 'stripe_customer_id', s.stripe_customer_id,
                                'updated_at', s.updated_at)
      from public.subscriptions s where s.user_id = p.id),
    'invoices_total', (select count(*) from public.invoices i where i.owner_id = p.id),
    'invoices_confirmed', (select count(*) from public.invoices i where i.owner_id = p.id and i.status = 'confirmed'),
    'invoices_draft', (select count(*) from public.invoices i where i.owner_id = p.id and i.status = 'draft'),
    'documents_total', (select count(*) from public.documents d where d.owner_id = p.id),
    'api_keys_active', (select count(*) from public.api_keys k where k.user_id = p.id and k.revoked_at is null),
    'ai_connections_active', (select count(*) from public.ai_connections c where c.user_id = p.id and c.revoked_at is null)
  ) into v
  from public.profiles p left join auth.users u on u.id = p.id
  where p.id = p_id;
  return v;
end $$;

-- Suscripciones: filtro por estado y plan, paginación por clave (updated_at, user_id).
create or replace function public.admin_list_subscriptions(
  p_status text default null,
  p_plan text default null,
  p_after_updated timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 50
) returns table (
  user_id uuid, email text, plan text, status text, current_period_end timestamptz,
  cancel_at_period_end boolean, has_stripe boolean, updated_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 201);
begin
  perform app_private.require_service_role();
  if p_status is not null and p_status not in ('active', 'trialing', 'past_due', 'canceled', 'incomplete', 'unpaid') then
    raise exception 'estado no válido';
  end if;
  if p_plan is not null and p_plan not in ('free', 'digital', 'pro', 'profesional') then
    raise exception 'plan no válido';
  end if;
  return query
  select s.user_id, u.email::text, s.plan, s.status, s.current_period_end, s.cancel_at_period_end,
         (s.stripe_subscription_id is not null), s.updated_at
  from public.subscriptions s left join auth.users u on u.id = s.user_id
  where (p_status is null or s.status = p_status)
    and (p_plan is null or s.plan = p_plan)
    and (p_after_updated is null or (s.updated_at, s.user_id) < (p_after_updated, coalesce(p_after_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by s.updated_at desc, s.user_id desc
  limit v_limit;
end $$;

-- Cada función nueva: sin EXECUTE para PUBLIC/anon/authenticated; solo service_role.
revoke all on function public.admin_overview() from public, anon, authenticated;
revoke all on function public.admin_list_users(text, text, timestamptz, uuid, integer) from public, anon, authenticated;
revoke all on function public.admin_user_detail(uuid) from public, anon, authenticated;
revoke all on function public.admin_list_subscriptions(text, text, timestamptz, uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_overview() to service_role;
grant execute on function public.admin_list_users(text, text, timestamptz, uuid, integer) to service_role;
grant execute on function public.admin_user_detail(uuid) to service_role;
grant execute on function public.admin_list_subscriptions(text, text, timestamptz, uuid, integer) to service_role;
