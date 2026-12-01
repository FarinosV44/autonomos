-- =====================================================================
-- Planes y precios configurables desde /admin/planes/ (sin desplegar)
-- NO aplicada en ningún proyecto: se revisa y se aplica junto con las demás.
--
-- Qué guarda:
--  * plan_config: por plan, el precio MOSTRADO (céntimos, sin IVA) y los límites que sobrescriben los valores por defecto del
--    código (src/content/pricing.ts). Una fila ausente = valores del código. Stripe cobra lo que dice su Price
--    (scripts/stripe-setup.mjs): esta tabla NUNCA cambia un cobro.
--  * user_plan_overrides: excepciones por usuario (plan concedido, límites propios, condición de «fundador» con precio fijado,
--    caducidad y nota interna). El plan concedido da acceso a las funciones; no crea suscripción ni cobra nada.
--
-- Mismo modelo que 20261201000000_admin_backoffice.sql y 20261201001000_admin_cases.sql: las escrituras y las lecturas del
-- backoffice son funciones SQL que SOLO puede ejecutar service_role (sin EXECUTE para PUBLIC, anon ni authenticated; además
-- comprueban el rol del JWT). Cada escritura deja su fila en admin_audit_log EN LA MISMA transacción.
-- =====================================================================

-- Límites admitidos: las mismas claves que PlanLimits de src/content/pricing.ts.
create or replace function app_private.valid_plan_limits(p jsonb) returns boolean
language plpgsql immutable as $$
declare
  k text;
  v jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return false;
  end if;
  for k, v in select * from jsonb_each(p) loop
    if k in ('aiDocumentsPerMonth', 'assistantMessagesPerMonth', 'mcpCallsPerDay', 'storageMb') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < 0 or (v #>> '{}')::numeric > 10000000 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then
        return false;
      end if;
    elsif k in ('savedSimulations', 'manualOperationsPerMonth') then
      -- null = sin límite
      if jsonb_typeof(v) not in ('number', 'null') then
        return false;
      end if;
      if jsonb_typeof(v) = 'number' and ((v #>> '{}')::numeric < 0 or (v #>> '{}')::numeric > 10000000 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)) then
        return false;
      end if;
    elsif k = 'mcpPrivate' then
      if jsonb_typeof(v) <> 'boolean' then
        return false;
      end if;
    else
      return false;
    end if;
  end loop;
  return true;
end $$;

create table public.plan_config (
  plan_id text primary key check (plan_id in ('free', 'digital', 'pro', 'profesional')),
  -- Precio mostrado, en céntimos y sin IVA. null = el del código.
  monthly_cents integer check (monthly_cents between 0 and 1000000),
  yearly_cents integer check (yearly_cents between 0 and 10000000),
  limits jsonb not null default '{}'::jsonb check (app_private.valid_plan_limits(limits) and pg_column_size(limits) <= 1024),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create trigger plan_config_updated before update on public.plan_config for each row execute function public.set_updated_at();

create table public.user_plan_overrides (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- Plan al que se da acceso sin suscripción (cortesía, prueba, acuerdo). null = el que resulte de la suscripción.
  plan_override text check (plan_override in ('free', 'digital', 'pro', 'profesional')),
  -- Límites propios de este usuario (mismas claves que plan_config.limits).
  limits jsonb not null default '{}'::jsonb check (app_private.valid_plan_limits(limits) and pg_column_size(limits) <= 1024),
  founder boolean not null default false,
  -- Precio fijado del fundador (céntimos, sin IVA): se MUESTRA en su cuenta; el cobro lo fija el Price de Stripe de su suscripción.
  locked_monthly_cents integer check (locked_monthly_cents between 0 and 1000000),
  locked_yearly_cents integer check (locked_yearly_cents between 0 and 10000000),
  -- Nota interna: el titular de la cuenta NO la lee (sin GRANT de columna).
  note text check (length(note) <= 500),
  expires_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create trigger user_plan_overrides_updated before update on public.user_plan_overrides for each row execute function public.set_updated_at();

alter table public.plan_config enable row level security;
alter table public.user_plan_overrides enable row level security;
-- plan_config: sin políticas ni GRANT para el cliente. Solo service_role (el servidor la lee para pintar precios y límites).
revoke all on public.plan_config from anon, authenticated;
grant select on public.plan_config to service_role;
-- user_plan_overrides: el titular lee SU fila, sin la nota ni quién la editó; escribe solo service_role.
revoke all on public.user_plan_overrides from anon, authenticated;
grant select (user_id, plan_override, limits, founder, locked_monthly_cents, locked_yearly_cents, expires_at) on public.user_plan_overrides to authenticated;
grant select on public.user_plan_overrides to service_role;
create policy overrides_select on public.user_plan_overrides for select to authenticated using (user_id = auth.uid());
create policy mfa_required on public.user_plan_overrides as restrictive for all to authenticated using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));

-- ---------------------------------------------------------------------
-- Aplicación de los límites EN LA BASE DE DATOS (la web comprueba antes para dar un mensaje amable, pero la fuente de verdad
-- es esta: un cliente que llame a la API de Supabase directamente no se salta el tope, y dos altas simultáneas no lo superan).
-- Solo actúa con el interruptor billing_config.enforce_limits activado (lo activa el titular al abrir el cobro, junto con
-- BILLING_ENABLED, desde /admin/planes/). Apagado, todo queda abierto como hasta ahora.
-- ---------------------------------------------------------------------
create table public.billing_config (
  id boolean primary key default true check (id),
  enforce_limits boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.billing_config default values;
alter table public.billing_config enable row level security;
revoke all on public.billing_config from anon, authenticated;
grant select on public.billing_config to service_role;

-- Límites por defecto de cada plan. DUPLICAN los de src/content/pricing.ts: tests/unit/admin-plans-rls.test.ts compara ambos
-- y falla si se desalinean.
create or replace function app_private.plan_default_limits(p_plan text) returns jsonb
language sql immutable as $$
  select case p_plan
    when 'free' then '{"aiDocumentsPerMonth":3,"assistantMessagesPerMonth":10,"mcpCallsPerDay":100,"storageMb":100,"savedSimulations":5,"manualOperationsPerMonth":20,"mcpPrivate":false}'::jsonb
    when 'digital' then '{"aiDocumentsPerMonth":50,"assistantMessagesPerMonth":100,"mcpCallsPerDay":500,"storageMb":2048,"savedSimulations":100,"manualOperationsPerMonth":null,"mcpPrivate":false}'::jsonb
    when 'pro' then '{"aiDocumentsPerMonth":250,"assistantMessagesPerMonth":500,"mcpCallsPerDay":2000,"storageMb":10240,"savedSimulations":100,"manualOperationsPerMonth":null,"mcpPrivate":true}'::jsonb
    when 'profesional' then '{"aiDocumentsPerMonth":250,"assistantMessagesPerMonth":500,"mcpCallsPerDay":2000,"storageMb":10240,"savedSimulations":100,"manualOperationsPerMonth":null,"mcpPrivate":true}'::jsonb
  end $$;

-- Límites efectivos de un usuario: plan por defecto <- plan_config <- excepción. Plan efectivo = el más alto entre la suscripción
-- al corriente y el concedido por una excepción que no haya caducado (igual que resolveEntitlements en TypeScript).
create or replace function app_private.effective_limits(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_plan text := 'free';
  v_order constant text[] := array['free', 'digital', 'pro', 'profesional'];
  v_sub_plan text;
  v_sub_status text;
  v_ov_plan text;
  v_ov_limits jsonb;
  v_limits jsonb;
begin
  select s.plan, s.status into v_sub_plan, v_sub_status from public.subscriptions s where s.user_id = p_user;
  if v_sub_plan is not null and v_sub_status in ('active', 'trialing') then
    v_plan := v_sub_plan;
  end if;
  select o.plan_override, o.limits into v_ov_plan, v_ov_limits
    from public.user_plan_overrides o where o.user_id = p_user and (o.expires_at is null or o.expires_at > now());
  if v_ov_plan is not null and array_position(v_order, v_ov_plan) > array_position(v_order, v_plan) then
    v_plan := v_ov_plan;
  end if;
  v_limits := app_private.plan_default_limits(v_plan)
    || coalesce((select c.limits from public.plan_config c where c.plan_id = v_plan), '{}'::jsonb)
    || coalesce(v_ov_limits, '{}'::jsonb);
  return v_limits;
end $$;

create or replace function app_private.limit_of(p_limits jsonb, p_key text) returns bigint
language sql immutable as $$ select case when jsonb_typeof(p_limits -> p_key) = 'number' then (p_limits ->> p_key)::bigint end $$;

-- Operaciones al mes (mes natural en hora de Madrid). Bloqueo por usuario: dos altas a la vez no pasan del tope.
create or replace function app_private.enforce_manual_operations() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_limit bigint;
  v_n bigint;
begin
  if not (select b.enforce_limits from public.billing_config b) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ops:' || new.owner_id::text, 0));
  v_limit := app_private.limit_of(app_private.effective_limits(new.owner_id), 'manualOperationsPerMonth');
  if v_limit is null then
    return new;
  end if;
  select count(*) into v_n from public.invoices i
   where i.owner_id = new.owner_id and i.created_at >= (date_trunc('month', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid');
  if v_n >= v_limit then
    raise exception 'plan_limit:manual_operations' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger invoices_plan_limit before insert on public.invoices for each row execute function app_private.enforce_manual_operations();

create or replace function app_private.enforce_saved_simulations() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_limit bigint;
  v_n bigint;
begin
  if not (select b.enforce_limits from public.billing_config b) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sims:' || new.owner_id::text, 0));
  v_limit := app_private.limit_of(app_private.effective_limits(new.owner_id), 'savedSimulations');
  if v_limit is null then
    return new;
  end if;
  select count(*) into v_n from public.simulations s where s.owner_id = new.owner_id;
  if v_n >= v_limit then
    raise exception 'plan_limit:simulations' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger simulations_plan_limit before insert on public.simulations for each row execute function app_private.enforce_saved_simulations();

-- Almacenamiento: suma de size_bytes del titular. size_bytes lo escribe el cliente en el alta, así que si el objeto ya está en
-- storage.objects se toma SU tamaño real (metadata.size) y no el declarado; sin objeto no hay con qué contrastarlo.
create or replace function app_private.enforce_storage() returns trigger
language plpgsql security definer set search_path = public, storage, pg_temp as $$
declare
  v_real bigint;
  v_limit bigint;
  v_used bigint;
begin
  select (o.metadata ->> 'size')::bigint into v_real from storage.objects o where o.bucket_id = 'documents' and o.name = new.storage_path limit 1;
  if v_real is not null and v_real > 0 then
    new.size_bytes := least(v_real, 2147483647)::int;
  end if;
  if not (select b.enforce_limits from public.billing_config b) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('storage:' || new.owner_id::text, 0));
  v_limit := app_private.limit_of(app_private.effective_limits(new.owner_id), 'storageMb');
  if v_limit is null then
    return new;
  end if;
  select coalesce(sum(d.size_bytes), 0) into v_used from public.documents d where d.owner_id = new.owner_id;
  if v_used + new.size_bytes > v_limit * 1024 * 1024 then
    raise exception 'plan_limit:storage' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger documents_plan_limit before insert on public.documents for each row execute function app_private.enforce_storage();

revoke all on function app_private.plan_default_limits(text) from public, anon, authenticated;
revoke all on function app_private.effective_limits(uuid) from public, anon, authenticated;
revoke all on function app_private.limit_of(jsonb, text) from public, anon, authenticated;
revoke all on function app_private.enforce_manual_operations() from public, anon, authenticated;
revoke all on function app_private.enforce_saved_simulations() from public, anon, authenticated;
revoke all on function app_private.enforce_storage() from public, anon, authenticated;
grant execute on function app_private.plan_default_limits(text) to service_role;
grant execute on function app_private.effective_limits(uuid) to service_role;

-- ---------------------------------------------------------------------
-- Funciones del backoffice: solo service_role
-- ---------------------------------------------------------------------
create or replace function app_private.require_admin_user(p_admin uuid) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  if not exists (select 1 from public.staff s where s.user_id = p_admin and s.role = 'admin' and s.active) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end $$;

create or replace function public.admin_list_plan_config() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  return coalesce((
    select jsonb_agg(jsonb_build_object('plan_id', c.plan_id, 'monthly_cents', c.monthly_cents, 'yearly_cents', c.yearly_cents,
                                        'limits', c.limits, 'updated_at', c.updated_at) order by c.plan_id)
    from public.plan_config c), '[]'::jsonb);
end $$;

create or replace function public.admin_set_plan_config(
  p_admin uuid, p_admin_email text, p_plan text, p_monthly_cents integer, p_yearly_cents integer, p_limits jsonb
) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_admin_user(p_admin);
  if p_plan not in ('free', 'digital', 'pro', 'profesional') then
    raise exception 'plan no válido';
  end if;
  if not app_private.valid_plan_limits(coalesce(p_limits, '{}'::jsonb)) then
    raise exception 'límites no válidos';
  end if;
  insert into public.plan_config as c (plan_id, monthly_cents, yearly_cents, limits, updated_by)
  values (p_plan, p_monthly_cents, p_yearly_cents, coalesce(p_limits, '{}'::jsonb), p_admin)
  on conflict (plan_id) do update
    set monthly_cents = excluded.monthly_cents, yearly_cents = excluded.yearly_cents, limits = excluded.limits, updated_by = p_admin;
  insert into public.admin_audit_log (admin_id, admin_email, action, path, target_id, meta)
  values (p_admin, left(p_admin_email, 320), 'plan.config_set', '/admin/planes/', p_plan,
          jsonb_build_object('monthly_cents', p_monthly_cents, 'yearly_cents', p_yearly_cents, 'limits', coalesce(p_limits, '{}'::jsonb)));
end $$;

create or replace function public.admin_reset_plan_config(p_admin uuid, p_admin_email text, p_plan text) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_rows integer;
begin
  perform app_private.require_admin_user(p_admin);
  delete from public.plan_config where plan_id = p_plan;
  get diagnostics v_rows = row_count;
  insert into public.admin_audit_log (admin_id, admin_email, action, path, target_id, meta)
  values (p_admin, left(p_admin_email, 320), 'plan.config_reset', '/admin/planes/', left(p_plan, 80), jsonb_build_object('existed', v_rows = 1));
  return v_rows = 1;
end $$;

create or replace function public.admin_list_user_overrides(p_limit integer default 200) returns table (
  user_id uuid, email text, plan_override text, limits jsonb, founder boolean, locked_monthly_cents integer,
  locked_yearly_cents integer, note text, expires_at timestamptz, updated_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  return query
  select o.user_id, u.email::text, o.plan_override, o.limits, o.founder, o.locked_monthly_cents, o.locked_yearly_cents,
         o.note, o.expires_at, o.updated_at
  from public.user_plan_overrides o left join auth.users u on u.id = o.user_id
  order by o.updated_at desc, o.user_id
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end $$;

create or replace function public.admin_set_user_override(
  p_admin uuid, p_admin_email text, p_user_email text, p_plan_override text, p_limits jsonb, p_founder boolean,
  p_locked_monthly integer, p_locked_yearly integer, p_note text, p_expires timestamptz
) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_user uuid;
begin
  perform app_private.require_admin_user(p_admin);
  if p_plan_override is not null and p_plan_override not in ('free', 'digital', 'pro', 'profesional') then
    raise exception 'plan no válido';
  end if;
  if not app_private.valid_plan_limits(coalesce(p_limits, '{}'::jsonb)) then
    raise exception 'límites no válidos';
  end if;
  select u.id into v_user from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = lower(btrim(p_user_email));
  if v_user is null then
    raise exception 'usuario no encontrado';
  end if;
  insert into public.user_plan_overrides as o (user_id, plan_override, limits, founder, locked_monthly_cents, locked_yearly_cents, note, expires_at, updated_by)
  values (v_user, p_plan_override, coalesce(p_limits, '{}'::jsonb), coalesce(p_founder, false), p_locked_monthly, p_locked_yearly,
          nullif(btrim(p_note), ''), p_expires, p_admin)
  on conflict (user_id) do update
    set plan_override = excluded.plan_override, limits = excluded.limits, founder = excluded.founder,
        locked_monthly_cents = excluded.locked_monthly_cents, locked_yearly_cents = excluded.locked_yearly_cents,
        note = excluded.note, expires_at = excluded.expires_at, updated_by = p_admin;
  -- Solo metadatos: nunca el texto de la nota.
  insert into public.admin_audit_log (admin_id, admin_email, action, path, target_id, meta)
  values (p_admin, left(p_admin_email, 320), 'plan.override_set', '/admin/planes/', v_user::text,
          jsonb_build_object('plan_override', p_plan_override, 'founder', coalesce(p_founder, false), 'limits', coalesce(p_limits, '{}'::jsonb),
                             'locked_monthly', p_locked_monthly, 'locked_yearly', p_locked_yearly, 'expires', p_expires, 'note_chars', coalesce(length(btrim(p_note)), 0)));
  return v_user;
end $$;

create or replace function public.admin_delete_user_override(p_admin uuid, p_admin_email text, p_user uuid) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_rows integer;
begin
  perform app_private.require_admin_user(p_admin);
  delete from public.user_plan_overrides where user_id = p_user;
  get diagnostics v_rows = row_count;
  insert into public.admin_audit_log (admin_id, admin_email, action, path, target_id, meta)
  values (p_admin, left(p_admin_email, 320), 'plan.override_deleted', '/admin/planes/', p_user::text, jsonb_build_object('existed', v_rows = 1));
  return v_rows = 1;
end $$;

create or replace function public.admin_get_billing_enforcement() returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  return (select b.enforce_limits from public.billing_config b);
end $$;

create or replace function public.admin_set_billing_enforcement(p_admin uuid, p_admin_email text, p_enabled boolean) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_admin_user(p_admin);
  if p_enabled is null then
    raise exception 'valor no válido';
  end if;
  update public.billing_config set enforce_limits = p_enabled, updated_by = p_admin where id;
  insert into public.admin_audit_log (admin_id, admin_email, action, path, target_id, meta)
  values (p_admin, left(p_admin_email, 320), 'plan.enforcement_set', '/admin/planes/', null, jsonb_build_object('enabled', p_enabled));
end $$;
revoke all on function public.admin_get_billing_enforcement() from public, anon, authenticated;
revoke all on function public.admin_set_billing_enforcement(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_get_billing_enforcement() to service_role;
grant execute on function public.admin_set_billing_enforcement(uuid, text, boolean) to service_role;

revoke all on function app_private.require_admin_user(uuid) from public, anon, authenticated;
revoke all on function app_private.valid_plan_limits(jsonb) from public, anon, authenticated;
grant execute on function app_private.valid_plan_limits(jsonb) to service_role;
revoke all on function public.admin_list_plan_config() from public, anon, authenticated;
revoke all on function public.admin_set_plan_config(uuid, text, text, integer, integer, jsonb) from public, anon, authenticated;
revoke all on function public.admin_reset_plan_config(uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_list_user_overrides(integer) from public, anon, authenticated;
revoke all on function public.admin_set_user_override(uuid, text, text, text, jsonb, boolean, integer, integer, text, timestamptz) from public, anon, authenticated;
revoke all on function public.admin_delete_user_override(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_list_plan_config() to service_role;
grant execute on function public.admin_set_plan_config(uuid, text, text, integer, integer, jsonb) to service_role;
grant execute on function public.admin_reset_plan_config(uuid, text, text) to service_role;
grant execute on function public.admin_list_user_overrides(integer) to service_role;
grant execute on function public.admin_set_user_override(uuid, text, text, text, jsonb, boolean, integer, integer, text, timestamptz) to service_role;
grant execute on function public.admin_delete_user_override(uuid, text, uuid) to service_role;
