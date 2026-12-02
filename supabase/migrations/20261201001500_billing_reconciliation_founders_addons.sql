-- =====================================================================
-- Facturación: conciliación con Stripe, cambios de plan, clientes fundadores y paquetes adicionales
-- NO aplicada en ningún proyecto: se revisa y se aplica junto con las demás.
--
-- 1. subscriptions: intervalo de cobro, cambio programado (downgrade a fin de periodo) y marca de última conciliación.
-- 2. billing_reconciliation_runs / billing_discrepancies: informe de la conciliación periódica con Stripe.
-- 3. plan_config: precio de fundador (mensual y anual) y fecha límite de la oferta, editables desde /admin/planes/.
-- 4. addon_packs / addon_purchases: paquetes de lecturas con IA extra que suman cuota y caducan según la regla del paquete;
--    document_consume_ocr / document_refund_ocr los gastan DESPUÉS de la cuota del plan.
--
-- Mismo modelo que 20261201001200_plan_config.sql: las tablas nuevas no tienen acceso de cliente (salvo que cada titular lea sus
-- compras), llevan la política restrictiva mfa_required y todo lo que escribe es una función SQL que solo ejecuta service_role.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. subscriptions
-- ---------------------------------------------------------------------
alter table public.subscriptions
  add column billing_interval text check (billing_interval in ('month', 'year')),
  add column pending_plan text check (pending_plan in ('digital', 'pro', 'profesional')),
  add column pending_interval text check (pending_interval in ('month', 'year')),
  add column pending_change_at timestamptz,
  add column stripe_schedule_id text,
  add column reconciled_at timestamptz;
create index subscriptions_reconcile_idx on public.subscriptions (reconciled_at nulls first) where stripe_customer_id is not null;

-- Eventos pendientes de reproceso: los que no están procesados.
create index stripe_webhook_events_open_idx on public.stripe_webhook_events (status, updated_at) where status <> 'processed';

-- ---------------------------------------------------------------------
-- 2. Conciliación
-- ---------------------------------------------------------------------
create table public.billing_reconciliation_runs (
  id uuid primary key default gen_random_uuid(),
  trigger text not null check (trigger in ('cron', 'admin')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'ok', 'discrepancies', 'error')),
  checked integer not null default 0 check (checked >= 0),
  discrepancies integer not null default 0 check (discrepancies >= 0),
  repaired integer not null default 0 check (repaired >= 0),
  events_retried integer not null default 0 check (events_retried >= 0),
  events_failed integer not null default 0 check (events_failed >= 0),
  repair boolean not null default true,
  error text check (length(error) <= 500),
  admin_id uuid
);
-- Una sola conciliación en curso a la vez (cron y botón del admin no se pisan).
create unique index billing_reconciliation_one_running on public.billing_reconciliation_runs ((true)) where status = 'running';
create index billing_reconciliation_runs_started_idx on public.billing_reconciliation_runs (started_at desc);

create table public.billing_discrepancies (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.billing_reconciliation_runs (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  stripe_customer_id text,
  stripe_subscription_id text,
  kind text not null check (kind in ('state_mismatch', 'missing_local', 'orphan_local')),
  -- Solo metadatos de facturación (campos que difieren y sus valores); nunca datos personales ni importes de clientes.
  detail jsonb not null default '{}'::jsonb check (pg_column_size(detail) <= 2048),
  status text not null default 'open' check (status in ('open', 'repaired', 'ignored')),
  detected_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index billing_discrepancies_open_idx on public.billing_discrepancies (detected_at desc) where status = 'open';
create index billing_discrepancies_run_idx on public.billing_discrepancies (run_id);

-- ---------------------------------------------------------------------
-- 3. Fundadores: precio y fecha límite de la oferta por plan
-- ---------------------------------------------------------------------
alter table public.plan_config
  add column founder_monthly_cents integer check (founder_monthly_cents between 0 and 1000000),
  add column founder_yearly_cents integer check (founder_yearly_cents between 0 and 10000000),
  -- Hasta cuándo se ofrece el precio de fundador a quien contrate por primera vez. Quien ya es fundador (marca en
  -- user_plan_overrides) lo conserva siempre. null = sin fecha límite (solo para los marcados por nosotros).
  add column founder_until timestamptz;

create or replace function public.admin_list_plan_config() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  return coalesce((
    select jsonb_agg(jsonb_build_object('plan_id', c.plan_id, 'monthly_cents', c.monthly_cents, 'yearly_cents', c.yearly_cents,
                                        'limits', c.limits, 'updated_at', c.updated_at,
                                        'founder_monthly_cents', c.founder_monthly_cents, 'founder_yearly_cents', c.founder_yearly_cents,
                                        'founder_until', c.founder_until) order by c.plan_id)
    from public.plan_config c), '[]'::jsonb);
end $$;

-- Guardar precios de fundador no toca el precio ni los límites del plan (la fila se crea vacía si no existía).
create or replace function public.admin_set_plan_founder(
  p_admin uuid, p_admin_email text, p_plan text, p_monthly_cents integer, p_yearly_cents integer, p_until timestamptz
) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_admin_user(p_admin);
  if p_plan not in ('digital', 'pro') then
    raise exception 'plan no válido';
  end if;
  if (p_monthly_cents is not null and (p_monthly_cents < 0 or p_monthly_cents > 1000000))
     or (p_yearly_cents is not null and (p_yearly_cents < 0 or p_yearly_cents > 10000000)) then
    raise exception 'precio no válido';
  end if;
  insert into public.plan_config as c (plan_id, founder_monthly_cents, founder_yearly_cents, founder_until, updated_by)
  values (p_plan, p_monthly_cents, p_yearly_cents, p_until, p_admin)
  on conflict (plan_id) do update
    set founder_monthly_cents = excluded.founder_monthly_cents, founder_yearly_cents = excluded.founder_yearly_cents,
        founder_until = excluded.founder_until, updated_by = p_admin;
  insert into public.admin_audit_log (admin_id, admin_email, action, path, target_id, meta)
  values (p_admin, left(p_admin_email, 320), 'plan.founder_set', '/admin/planes/', p_plan,
          jsonb_build_object('founder_monthly_cents', p_monthly_cents, 'founder_yearly_cents', p_yearly_cents, 'founder_until', p_until));
end $$;
revoke all on function public.admin_set_plan_founder(uuid, text, text, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_set_plan_founder(uuid, text, text, integer, integer, timestamptz) to service_role;

-- ---------------------------------------------------------------------
-- 4. Paquetes adicionales
-- ---------------------------------------------------------------------
create table public.addon_packs (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{1,39}$'),
  label text not null check (length(label) between 1 and 80),
  -- Qué cuota amplía. Hoy solo las lecturas de documentos con IA (el único consumo conectado a los paquetes).
  metric text not null default 'ai_documents' check (metric in ('ai_documents')),
  quantity integer not null check (quantity between 1 and 100000),
  -- Precio MOSTRADO (céntimos, sin IVA). Stripe cobra lo que dice su Price addon_<id>: si no coinciden, no se vende.
  price_cents integer not null check (price_cents between 1 and 1000000),
  -- Días de validez desde la compra; null = no caduca.
  validity_days integer check (validity_days between 1 and 3650),
  active boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create trigger addon_packs_updated before update on public.addon_packs for each row execute function public.set_updated_at();

create table public.addon_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  pack_id text not null references public.addon_packs (id),
  metric text not null check (metric in ('ai_documents')),
  quantity integer not null check (quantity > 0),
  remaining integer not null check (remaining >= 0 and remaining <= quantity),
  purchased_at timestamptz not null default now(),
  expires_at timestamptz,
  status text not null default 'active' check (status in ('active', 'refunded')),
  -- Idempotencia: cada pago de Stripe concede sus créditos una sola vez, aunque el evento llegue repetido o desordenado.
  stripe_checkout_session_id text not null unique,
  stripe_payment_intent_id text unique,
  last_consumed_at timestamptz
);
create index addon_purchases_user_idx on public.addon_purchases (user_id, expires_at nulls last) where status = 'active' and remaining > 0;

alter table public.billing_reconciliation_runs enable row level security;
alter table public.billing_discrepancies enable row level security;
alter table public.addon_packs enable row level security;
alter table public.addon_purchases enable row level security;
revoke all on public.billing_reconciliation_runs from anon, authenticated;
revoke all on public.billing_discrepancies from anon, authenticated;
revoke all on public.addon_packs from anon, authenticated;
revoke all on public.addon_purchases from anon, authenticated;
-- El titular lee SUS compras (no el pago de Stripe); escribe solo service_role.
grant select (id, user_id, pack_id, metric, quantity, remaining, purchased_at, expires_at, status) on public.addon_purchases to authenticated;
create policy addon_purchases_select on public.addon_purchases for select to authenticated using (user_id = auth.uid());
create policy mfa_required on public.billing_reconciliation_runs as restrictive for all to authenticated using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));
create policy mfa_required on public.billing_discrepancies as restrictive for all to authenticated using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));
create policy mfa_required on public.addon_packs as restrictive for all to authenticated using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));
create policy mfa_required on public.addon_purchases as restrictive for all to authenticated using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));

-- Paquete propuesto, DESACTIVADO hasta que el titular fije el precio, cree su Price en Stripe (scripts/stripe-setup.mjs) y lo active.
insert into public.addon_packs (id, label, metric, quantity, price_cents, validity_days, active)
values ('scans_25', '25 lecturas de documentos con IA', 'ai_documents', 25, 490, 365, false);

-- Concede los créditos de un pago de Stripe. Idempotente: devuelve null si esa sesión ya se había concedido.
create or replace function public.grant_addon_purchase(p_user uuid, p_pack text, p_session text, p_payment_intent text) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_pack public.addon_packs;
  v_id uuid;
begin
  perform app_private.require_service_role();
  select * into v_pack from public.addon_packs where id = p_pack;
  if not found then
    raise exception 'paquete no encontrado' using errcode = '22023';
  end if;
  insert into public.addon_purchases (user_id, pack_id, metric, quantity, remaining, expires_at, stripe_checkout_session_id, stripe_payment_intent_id)
  values (p_user, v_pack.id, v_pack.metric, v_pack.quantity, v_pack.quantity,
          case when v_pack.validity_days is null then null else now() + make_interval(days => v_pack.validity_days) end,
          p_session, p_payment_intent)
  on conflict (stripe_checkout_session_id) do nothing
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.grant_addon_purchase(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.grant_addon_purchase(uuid, text, text, text) to service_role;

-- Reembolso total del pago: los créditos sin gastar dejan de valer (los ya gastados no se reclaman).
create or replace function public.revoke_addon_purchase(p_payment_intent text) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  update public.addon_purchases set status = 'refunded', remaining = 0
   where stripe_payment_intent_id = p_payment_intent and status = 'active';
  return found;
end $$;
revoke all on function public.revoke_addon_purchase(text) from public, anon, authenticated;
grant execute on function public.revoke_addon_purchase(text) to service_role;

-- Créditos vigentes de un usuario y la primera fecha de caducidad.
create or replace function public.addon_credits(p_user uuid, p_metric text) returns table (remaining bigint, next_expiry timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  return query
  select coalesce(sum(p.remaining), 0)::bigint, min(p.expires_at)
    from public.addon_purchases p
   where p.user_id = p_user and p.metric = p_metric and p.status = 'active' and p.remaining > 0 and (p.expires_at is null or p.expires_at > now());
end $$;
revoke all on function public.addon_credits(uuid, text) from public, anon, authenticated;
grant execute on function public.addon_credits(uuid, text) to service_role;

-- Cuota de lecturas: primero la del plan (igual que antes) y, agotada, los paquetes que caducan antes. Devuelve lo que queda tras
-- consumir una (del plan, o créditos restantes) o -1 si no queda nada. Toda la decisión ocurre en una transacción con bloqueo de fila.
create or replace function public.document_consume_ocr(p_user uuid, p_limit integer, p_period text) returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_value bigint;
  v_pack uuid;
  v_left bigint;
begin
  perform app_private.require_service_role();
  if p_user is null or p_limit is null or p_limit < 0 or p_limit > 100000 or p_period is null or p_period !~ '^([0-9]{4}-[0-9]{2}|trial)$' then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  if p_limit > 0 then
    insert into public.usage_counters as u (user_id, period, metric, value)
    values (p_user, p_period, 'ocr_docs', 1)
    on conflict (user_id, period, metric) do update set value = u.value + 1 where u.value < p_limit
    returning u.value into v_value;
    if v_value is not null then
      return (p_limit - v_value)::integer;
    end if;
  end if;
  -- Cuota del plan agotada: se gasta un crédito del paquete que antes caduca.
  select p.id into v_pack
    from public.addon_purchases p
   where p.user_id = p_user and p.metric = 'ai_documents' and p.status = 'active' and p.remaining > 0 and (p.expires_at is null or p.expires_at > now())
   order by p.expires_at nulls last, p.purchased_at, p.id
   limit 1
   for update;
  if v_pack is null then
    return -1;
  end if;
  update public.addon_purchases set remaining = remaining - 1, last_consumed_at = now() where id = v_pack;
  select coalesce(sum(p.remaining), 0) into v_left
    from public.addon_purchases p
   where p.user_id = p_user and p.metric = 'ai_documents' and p.status = 'active' and (p.expires_at is null or p.expires_at > now());
  return v_left::integer;
end $$;
revoke all on function public.document_consume_ocr(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.document_consume_ocr(uuid, integer, text) to service_role;

-- Devuelve la lectura reservada si no terminó bien. Si el último gasto de los últimos 30 minutos salió de un paquete, vuelve ahí
-- (la cuota total disponible es la misma); si no, al contador del plan. Nunca baja de cero ni supera lo comprado.
create or replace function public.document_refund_ocr(p_user uuid, p_period text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_pack uuid;
begin
  perform app_private.require_service_role();
  select p.id into v_pack
    from public.addon_purchases p
   where p.user_id = p_user and p.metric = 'ai_documents' and p.status = 'active' and p.remaining < p.quantity
     and p.last_consumed_at is not null and p.last_consumed_at > now() - interval '30 minutes'
   order by p.last_consumed_at desc
   limit 1
   for update;
  if v_pack is not null then
    update public.addon_purchases set remaining = remaining + 1, last_consumed_at = null where id = v_pack;
    return;
  end if;
  update public.usage_counters
     set value = greatest(value - 1, 0)
   where user_id = p_user and period = p_period and metric = 'ocr_docs';
end $$;
revoke all on function public.document_refund_ocr(uuid, text) from public, anon, authenticated;
grant execute on function public.document_refund_ocr(uuid, text) to service_role;

-- Backoffice: catálogo y compras de paquetes.
create or replace function public.admin_list_addon_packs() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'label', a.label, 'metric', a.metric, 'quantity', a.quantity, 'price_cents', a.price_cents,
                                        'validity_days', a.validity_days, 'active', a.active, 'updated_at', a.updated_at) order by a.id)
    from public.addon_packs a), '[]'::jsonb);
end $$;

create or replace function public.admin_set_addon_pack(
  p_admin uuid, p_admin_email text, p_id text, p_label text, p_quantity integer, p_price_cents integer, p_validity_days integer, p_active boolean
) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_admin_user(p_admin);
  if p_id is null or p_id !~ '^[a-z][a-z0-9_]{1,39}$' then
    raise exception 'identificador no válido';
  end if;
  if p_label is null or length(btrim(p_label)) not between 1 and 80 or p_quantity is null or p_quantity not between 1 and 100000
     or p_price_cents is null or p_price_cents not between 1 and 1000000 or (p_validity_days is not null and p_validity_days not between 1 and 3650) then
    raise exception 'paquete no válido';
  end if;
  insert into public.addon_packs as a (id, label, quantity, price_cents, validity_days, active, updated_by)
  values (p_id, btrim(p_label), p_quantity, p_price_cents, p_validity_days, coalesce(p_active, false), p_admin)
  on conflict (id) do update
    set label = excluded.label, quantity = excluded.quantity, price_cents = excluded.price_cents,
        validity_days = excluded.validity_days, active = excluded.active, updated_by = p_admin;
  insert into public.admin_audit_log (admin_id, admin_email, action, path, target_id, meta)
  values (p_admin, left(p_admin_email, 320), 'addon.pack_set', '/admin/planes/', p_id,
          jsonb_build_object('quantity', p_quantity, 'price_cents', p_price_cents, 'validity_days', p_validity_days, 'active', coalesce(p_active, false)));
end $$;

create or replace function public.admin_list_addon_purchases(p_limit integer default 100) returns table (
  id uuid, user_id uuid, email text, pack_id text, quantity integer, remaining integer, purchased_at timestamptz, expires_at timestamptz, status text
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  return query
  select p.id, p.user_id, u.email::text, p.pack_id, p.quantity, p.remaining, p.purchased_at, p.expires_at, p.status
    from public.addon_purchases p left join auth.users u on u.id = p.user_id
   order by p.purchased_at desc, p.id
   limit least(greatest(coalesce(p_limit, 100), 1), 500);
end $$;

revoke all on function public.admin_list_plan_config() from public, anon, authenticated;
revoke all on function public.admin_list_addon_packs() from public, anon, authenticated;
revoke all on function public.admin_set_addon_pack(uuid, text, text, text, integer, integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.admin_list_addon_purchases(integer) from public, anon, authenticated;
grant execute on function public.admin_list_plan_config() to service_role;
grant execute on function public.admin_list_addon_packs() to service_role;
grant execute on function public.admin_set_addon_pack(uuid, text, text, text, integer, integer, integer, boolean) to service_role;
grant execute on function public.admin_list_addon_purchases(integer) to service_role;
