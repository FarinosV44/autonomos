-- =====================================================================
-- Derechos de acceso, portabilidad y supresión (RGPD arts. 15, 17 y 20; issue #34)
--
-- La exportación no necesita base de datos nueva: se genera en el servidor con la sesión del titular (RLS).
-- Esta migración soporta el BORRADO DE CUENTA:
--
--  * account_erasures: solicitud de borrado y su progreso (paso alcanzado, intentos, último código de error). SIN clave
--    foránea a auth ni a perfiles, para que sobreviva al borrado del usuario y el proceso sea reanudable. Al terminar se
--    desvincula del titular (user_id = null): solo queda un identificador opaco de la solicitud.
--  * retained_invoices / retained_billing: lo que se CONSERVA por obligación legal (facturas emitidas no borrador y registros
--    VeriFactu con vf_hash; datos de facturación de Stripe y compras de paquetes). Sin clave foránea a la cuenta, sin
--    política ni permiso para NINGÚN cliente (ni el titular, ni personal, ni administradores) y BLOQUEADAS (ni UPDATE, ni
--    DELETE, ni TRUNCATE, tampoco para service_role) hasta que vence su plazo: solo la función purge_expired_retention las
--    borra, y solo las vencidas. Plazos y criterio: docs/PRIVACY-RIGHTS.md (pendiente de revisión jurídica, #38).
--  * Funciones del proceso (solo service_role): erase_account_begin, erase_account_recheck, erase_account_progress,
--    erase_account_fail, erase_account_cancel, erase_account_data, erase_account_finish, erase_account_list_pending y
--    purge_expired_retention.
--  * billing_discrepancies admite el tipo 'erased_customer' (evento de Stripe de un cliente ya borrado con una suscripción viva
--    o un pago cobrado) y ya no exige una ejecución de conciliación (run_id puede ser null).
--
-- El orden del proceso lo gobierna el servidor (src/server/privacy/erase.ts): Stripe → bloqueo del acceso → archivos del
-- bucket → ESTA base de datos (erase_account_data) → usuario de auth → cierre. Los archivos del bucket no se pueden borrar
-- desde SQL (quedarían huérfanos en el almacenamiento), por eso erase_account_data exige que sus pasos previos consten.
--
-- No se añaden tablas con la política mfa_required: ningún cliente accede a ellas (recuento de mfa-rls sin cambios).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Conservación legal
-- ---------------------------------------------------------------------
create table public.retained_invoices (
  -- Id de la factura original (clave natural: repetir el proceso no duplica).
  id uuid primary key,
  -- Titular anterior: solo para reconstruir la cadena de registros VeriFactu. No es clave foránea: la cuenta ya no existe.
  former_owner_id uuid not null,
  erasure_id uuid not null,
  issuer_name text check (length(issuer_name) <= 120),
  issuer_tax_id text check (length(issuer_tax_id) <= 20),
  -- La fila completa de la factura tal como estaba (importes en céntimos, contraparte, registro vf_*).
  invoice jsonb not null check (jsonb_typeof(invoice) = 'object'),
  -- Trazabilidad de correcciones, sin el identificador de quien las hizo.
  corrections jsonb not null default '[]'::jsonb check (jsonb_typeof(corrections) = 'array'),
  -- Primer día en que ya no hace falta conservarla: 1 de enero del año de emisión + 7 (fin del sexto año natural posterior).
  retain_until date not null,
  erased_at timestamptz not null default now()
);
create index retained_invoices_owner_idx on public.retained_invoices (former_owner_id);
create index retained_invoices_until_idx on public.retained_invoices (retain_until);

create table public.retained_billing (
  former_owner_id uuid primary key,
  erasure_id uuid not null,
  stripe_customer_id text,
  -- Plan, estado, periodo y suscripción de Stripe en el momento del borrado.
  subscription jsonb check (subscription is null or jsonb_typeof(subscription) = 'object'),
  -- Compras de paquetes (importes y referencias de pago de Stripe), sin nada más.
  addon_purchases jsonb not null default '[]'::jsonb check (jsonb_typeof(addon_purchases) = 'array'),
  retain_until date not null,
  erased_at timestamptz not null default now()
);
create index retained_billing_customer_idx on public.retained_billing (stripe_customer_id) where stripe_customer_id is not null;
create index retained_billing_until_idx on public.retained_billing (retain_until);

-- Bloqueo: una fila conservada solo puede borrarse cuando su plazo ha vencido (y solo la función de depuración llega ahí:
-- service_role no tiene DELETE). Nunca se modifica. TRUNCATE siempre falla.
create or replace function app_private.retained_row_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.retain_until < current_date then
    return old;
  end if;
  raise exception '% is locked by legal retention until % (% not allowed)', tg_table_name, old.retain_until, tg_op using errcode = '42501';
end $$;
create or replace function app_private.retained_truncate_guard() returns trigger
language plpgsql as $$
begin
  raise exception '% is locked by legal retention (TRUNCATE not allowed)', tg_table_name using errcode = '42501';
end $$;
create trigger retained_invoices_lock before update or delete on public.retained_invoices for each row execute function app_private.retained_row_guard();
create trigger retained_invoices_truncate before truncate on public.retained_invoices for each statement execute function app_private.retained_truncate_guard();
create trigger retained_billing_lock before update or delete on public.retained_billing for each row execute function app_private.retained_row_guard();
create trigger retained_billing_truncate before truncate on public.retained_billing for each statement execute function app_private.retained_truncate_guard();

-- ---------------------------------------------------------------------
-- audit_log sigue siendo de solo inserción (nadie borra, ni TRUNCATE, ni service_role, ni el propietario) con UNA excepción
-- estrecha: erase_account_data puede DESVINCULAR a la persona de sus filas (client_id, actor_id y subject_id pasan a null) y no
-- cambiar nada más. Se exige el ajuste local a la transacción `app.erasing_account`, que solo fija esa función, y además ningún
-- cliente tiene privilegio de UPDATE sobre la tabla (ni service_role: revocado en core).
-- ---------------------------------------------------------------------
drop trigger audit_log_append_only on public.audit_log;
create trigger audit_log_append_only before delete or truncate on public.audit_log
  for each statement execute function app_private.audit_log_append_only();

create or replace function app_private.audit_log_update_guard() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.erasing_account', true), '') = 'on'
     and (to_jsonb(new) - 'client_id' - 'actor_id' - 'subject_id') = (to_jsonb(old) - 'client_id' - 'actor_id' - 'subject_id')
     and (new.client_id is not distinct from old.client_id or new.client_id is null)
     and (new.actor_id is not distinct from old.actor_id or new.actor_id is null)
     and (new.subject_id is not distinct from old.subject_id or new.subject_id is null) then
    return new;
  end if;
  raise exception 'audit_log is append-only (UPDATE not allowed)' using errcode = '42501';
end $$;
create trigger audit_log_update_guard before update on public.audit_log for each row execute function app_private.audit_log_update_guard();
revoke all on function app_private.audit_log_update_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Solicitudes de borrado (estado reanudable)
-- ---------------------------------------------------------------------
create table public.account_erasures (
  id uuid primary key default gen_random_uuid(),
  -- Sin clave foránea. Null cuando el proceso termina: ya no hay con qué vincularla.
  user_id uuid unique,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  -- Último paso COMPLETADO, en este orden. El servidor reanuda desde el siguiente.
  step text not null default 'started' check (step in ('started', 'stripe_done', 'locked', 'storage_done', 'data_erased')),
  attempts integer not null default 0 check (attempts >= 0),
  -- Código corto del último fallo (nunca un mensaje con datos).
  last_error text check (last_error ~ '^[a-z0-9_]{1,40}$'),
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint erasure_pending_has_user check ((status = 'pending') = (user_id is not null)),
  constraint erasure_completed_has_time check ((status = 'completed') = (completed_at is not null))
);
create index account_erasures_pending_idx on public.account_erasures (updated_at) where status = 'pending';

alter table public.retained_invoices enable row level security;
alter table public.retained_billing enable row level security;
alter table public.account_erasures enable row level security;
-- Sin políticas: denegado para anon y authenticated. Solo service_role, y con lo mínimo.
revoke all on public.retained_invoices, public.retained_billing, public.account_erasures from anon, authenticated, service_role;
grant select on public.retained_invoices, public.retained_billing, public.account_erasures to service_role;

-- ---------------------------------------------------------------------
-- Funciones del proceso (solo service_role)
-- ---------------------------------------------------------------------
create or replace function app_private.erasure_step_rank(p_step text) returns integer
language sql immutable as $$
  select array_position(array['started', 'stripe_done', 'locked', 'storage_done', 'data_erased'], p_step)
$$;

-- Encargos profesionales en curso: no se borra la cuenta con trabajo abierto (se cierra o se cancela antes).
create or replace function app_private.has_open_cases(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.cases c where c.client_id = p_user and c.status in ('quoted', 'accepted', 'in_progress', 'waiting_client'))
$$;

-- Abre la solicitud (o devuelve la que ya está en curso: reintentar no crea otra).
create or replace function public.erase_account_begin(p_user uuid) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  perform app_private.require_service_role();
  if p_user is null then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  select id into v_id from public.account_erasures where user_id = p_user and status = 'pending';
  if v_id is not null then
    return v_id;
  end if;
  if exists (select 1 from public.staff s where s.user_id = p_user) then
    raise exception 'staff_account' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  if app_private.has_open_cases(p_user) then
    raise exception 'open_cases' using errcode = '55000';
  end if;
  insert into public.account_erasures (user_id) values (p_user)
  on conflict (user_id) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.account_erasures where user_id = p_user and status = 'pending';
  end if;
  return v_id;
end $$;

-- Anota un paso externo completado. Solo avanza (repetir o ir hacia atrás no hace nada) y borra el último error.
create or replace function public.erase_account_progress(p_request uuid, p_step text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_status text;
begin
  perform app_private.require_service_role();
  if p_step is null or p_step not in ('stripe_done', 'locked', 'storage_done') then
    raise exception 'invalid step' using errcode = '22023';
  end if;
  select status into v_status from public.account_erasures where id = p_request for update;
  if v_status is null or v_status <> 'pending' then
    raise exception 'no_pending_request' using errcode = 'P0002';
  end if;
  update public.account_erasures
     set step = p_step, last_error = null, updated_at = now()
   where id = p_request and app_private.erasure_step_rank(p_step) > app_private.erasure_step_rank(step);
end $$;

-- Anota un fallo: solo un código corto (nunca el mensaje del proveedor) y suma un intento.
create or replace function public.erase_account_fail(p_request uuid, p_code text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  if p_code is null or p_code !~ '^[a-z0-9_]{1,40}$' then
    raise exception 'invalid code' using errcode = '22023';
  end if;
  update public.account_erasures
     set attempts = attempts + 1, last_error = p_code, updated_at = now()
   where id = p_request and status = 'pending';
end $$;

-- Vuelve a comprobar, ANTES de cada paso irreversible (Stripe, bloqueo, archivos), lo que erase_account_begin comprobó al abrir la
-- solicitud: la situación puede haber cambiado entre medias (p. ej. se presupuesta un encargo mientras Stripe fallaba). Devuelve null
-- si se puede seguir, o el código por el que no ('staff_account', 'open_cases'), que además queda anotado en last_error (sin sumar
-- intento: no es un fallo del proceso). No bloquea ni borra nada.
create or replace function public.erase_account_recheck(p_request uuid) returns text
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_user uuid;
  v_status text;
  v_code text;
begin
  perform app_private.require_service_role();
  select user_id, status into v_user, v_status from public.account_erasures where id = p_request for update;
  if v_status is null or v_status <> 'pending' or v_user is null then
    raise exception 'no_pending_request' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.staff s where s.user_id = v_user) then
    v_code := 'staff_account';
  elsif app_private.has_open_cases(v_user) then
    v_code := 'open_cases';
  end if;
  if v_code is not null then
    update public.account_erasures set last_error = v_code, updated_at = now() where id = p_request;
  end if;
  return v_code;
end $$;

-- La persona anula su solicitud mientras NO se ha bloqueado el acceso (pasos 'started' y 'stripe_done'). Devuelve 'canceled',
-- 'none' (no hay solicitud en curso) o 'too_late' (el acceso ya está bloqueado: el borrado sigue hasta el final). Si Stripe ya
-- canceló la suscripción, esa cancelación no se deshace.
create or replace function public.erase_account_cancel(p_user uuid) returns text
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_step text;
begin
  perform app_private.require_service_role();
  if p_user is null then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  select id, step into v_id, v_step from public.account_erasures where user_id = p_user and status = 'pending' for update;
  if v_id is null then
    return 'none';
  end if;
  if app_private.erasure_step_rank(v_step) >= app_private.erasure_step_rank('locked') then
    return 'too_late';
  end if;
  delete from public.account_erasures where id = v_id;
  insert into public.audit_log (actor_id, actor_kind, action, subject_table, subject_id, client_id, meta)
  values (p_user, 'user', 'account.erasure_canceled', 'account_erasures', v_id::text, p_user, jsonb_build_object('step', v_step));
  return 'canceled';
end $$;

-- Pendientes para reanudar (cron): solicitudes sin terminar y sin movimiento desde hace p_min_age_seconds, salvo las que no pueden
-- avanzar (encargos abiertos, cuenta del equipo).
create or replace function public.erase_account_list_pending(p_min_age_seconds integer, p_limit integer)
returns table (id uuid, user_id uuid, step text, attempts integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  if p_min_age_seconds is null or p_min_age_seconds < 0 or p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  return query
  select e.id, e.user_id, e.step, e.attempts
    from public.account_erasures e
   where e.status = 'pending' and e.updated_at <= now() - make_interval(secs => p_min_age_seconds)
     -- Con un encargo abierto (o si la cuenta ha pasado a ser del equipo) el proceso no puede avanzar: no se reintenta en bucle;
     -- en cuanto el encargo se cierra o se cancela, vuelve a la cola.
     and not app_private.has_open_cases(e.user_id)
     and not exists (select 1 from public.staff s where s.user_id = e.user_id)
   order by e.updated_at
   limit p_limit;
end $$;

-- Borra lo del titular y guarda lo que la ley obliga a conservar. UNA transacción: o queda todo o nada.
-- Idempotente: repetirla (p. ej. tras un fallo posterior en el proceso) no duplica lo conservado ni falla.
create or replace function public.erase_account_data(p_request uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_user uuid;
  v_status text;
  v_step text;
  v_name text;
  v_nif text;
  v_until date := ((date_trunc('year', now() at time zone 'Europe/Madrid') + interval '7 years')::date);
  v_customer text;
  v_sub jsonb;
  v_addons jsonb;
  v_has_billing boolean;
begin
  perform app_private.require_service_role();
  select user_id, status, step into v_user, v_status, v_step from public.account_erasures where id = p_request for update;
  if v_status is null or v_status <> 'pending' or v_user is null then
    raise exception 'no_pending_request' using errcode = 'P0002';
  end if;
  -- Los archivos del bucket se borran antes (la API de Storage, no SQL): sin ese paso, no se tocan los datos.
  if app_private.erasure_step_rank(v_step) < app_private.erasure_step_rank('storage_done') then
    raise exception 'step_order' using errcode = '55000';
  end if;
  if exists (select 1 from public.staff s where s.user_id = v_user) then
    raise exception 'staff_account' using errcode = '42501';
  end if;
  if app_private.has_open_cases(v_user) then
    raise exception 'open_cases' using errcode = '55000';
  end if;

  select p.full_name, p.tax_id into v_name, v_nif from public.profiles p where p.id = v_user;

  -- 1) Facturas emitidas no borrador y cualquier registro encadenado (VeriFactu). Plazo: fin del sexto año natural
  --    posterior al de emisión (art. 30 CCom; LGT arts. 66 y 70: 4 años de prescripción, ampliados por el Código de Comercio).
  insert into public.retained_invoices (id, former_owner_id, erasure_id, issuer_name, issuer_tax_id, invoice, corrections, retain_until)
  select i.id, v_user, p_request, v_name, v_nif, to_jsonb(i),
         coalesce((select jsonb_agg(jsonb_build_object('field', c.field, 'old_value', c.old_value, 'new_value', c.new_value, 'source', c.source, 'changed_at', c.changed_at) order by c.changed_at, c.id)
                     from public.invoice_corrections c where c.invoice_id = i.id), '[]'::jsonb),
         ((date_trunc('year', i.issue_date::timestamp) + interval '7 years')::date)
    from public.invoices i
   where i.owner_id = v_user and ((i.direction = 'issued' and i.status <> 'draft') or i.vf_hash is not null)
  on conflict (id) do nothing;

  -- 2) Datos de facturación de Stripe: cliente, suscripción y compras de paquetes (importes y referencias de pago).
  select s.stripe_customer_id,
         jsonb_build_object('plan', s.plan, 'status', s.status, 'stripe_subscription_id', s.stripe_subscription_id,
                            'current_period_end', s.current_period_end, 'billing_interval', s.billing_interval, 'updated_at', s.updated_at)
    into v_customer, v_sub
    from public.subscriptions s where s.user_id = v_user;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'pack_id', a.pack_id, 'quantity', a.quantity, 'purchased_at', a.purchased_at, 'status', a.status,
                                              'stripe_checkout_session_id', a.stripe_checkout_session_id, 'stripe_payment_intent_id', a.stripe_payment_intent_id) order by a.purchased_at), '[]'::jsonb)
    into v_addons from public.addon_purchases a where a.user_id = v_user;
  if v_customer is not null or jsonb_array_length(v_addons) > 0 then
    insert into public.retained_billing (former_owner_id, erasure_id, stripe_customer_id, subscription, addon_purchases, retain_until)
    values (v_user, p_request, v_customer, v_sub, v_addons, v_until)
    on conflict (former_owner_id) do nothing;
  end if;

  -- 3) Todo lo demás. Los expedientes (RESTRICT hacia el perfil) y sus mensajes primero; después el perfil, que arrastra por
  --    cascada documentos, facturas y sus correcciones, simulaciones, presentaciones, recordatorios, alertas, suscripción,
  --    contadores, claves y conexiones, asistente, reglas, saldos, excepciones de plan y compras de paquetes. Las filas de
  --    consumo (assistant_usage, document_usage) y de conciliación quedan sin titular (solo coste agregado).
  delete from public.cases where client_id = v_user;
  delete from public.profiles where id = v_user;

  -- 4) El registro de actividad se conserva (seguridad), pero ya no apunta a la persona.
  perform set_config('app.erasing_account', 'on', true);
  update public.audit_log
     set client_id = case when client_id = v_user then null else client_id end,
         actor_id = case when actor_id = v_user then null else actor_id end,
         subject_id = case when subject_id = v_user::text then null else subject_id end
   where client_id = v_user or actor_id = v_user or subject_id = v_user::text;
  perform set_config('app.erasing_account', 'off', true);

  update public.account_erasures set step = 'data_erased', last_error = null, updated_at = now() where id = p_request;

  select exists (select 1 from public.retained_billing b where b.former_owner_id = v_user) into v_has_billing;
  return jsonb_build_object(
    'retained_invoices', (select count(*) from public.retained_invoices r where r.former_owner_id = v_user),
    'retained_billing', v_has_billing);
end $$;

-- Cierra la solicitud: desvincula del titular y deja UNA fila de auditoría sin datos personales.
create or replace function public.erase_account_finish(p_request uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_status text;
  v_step text;
  v_attempts integer;
  v_invoices integer;
  v_billing boolean;
begin
  perform app_private.require_service_role();
  select status, step, attempts into v_status, v_step, v_attempts from public.account_erasures where id = p_request for update;
  if v_status is null then
    raise exception 'no_request' using errcode = 'P0002';
  end if;
  if v_status = 'completed' then
    return;
  end if;
  if v_step <> 'data_erased' then
    raise exception 'step_order' using errcode = '55000';
  end if;
  select count(*)::int into v_invoices from public.retained_invoices where erasure_id = p_request;
  select exists (select 1 from public.retained_billing where erasure_id = p_request) into v_billing;
  update public.account_erasures set status = 'completed', user_id = null, completed_at = now(), last_error = null, updated_at = now() where id = p_request;
  -- Solo recuentos y el identificador opaco de la solicitud: ni usuario, ni correo, ni NIF, ni importes.
  insert into public.audit_log (actor_kind, action, subject_table, subject_id, meta)
  values ('system', 'account.erased', 'account_erasures', p_request::text,
          jsonb_build_object('retained_invoices', v_invoices, 'retained_billing', v_billing, 'attempts', v_attempts));
end $$;

-- Depura lo conservado cuyo plazo ha vencido. Es la ÚNICA vía de borrado (service_role no tiene DELETE).
create or replace function public.purge_expired_retention() returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_invoices integer;
  v_billing integer;
begin
  perform app_private.require_service_role();
  with d as (delete from public.retained_invoices where retain_until < current_date returning 1) select count(*)::int into v_invoices from d;
  with d as (delete from public.retained_billing where retain_until < current_date returning 1) select count(*)::int into v_billing from d;
  if v_invoices + v_billing > 0 then
    insert into public.audit_log (actor_kind, action, subject_table, meta)
    values ('system', 'retention.purged', 'retained', jsonb_build_object('retained_invoices', v_invoices, 'retained_billing', v_billing));
  end if;
  return jsonb_build_object('retained_invoices', v_invoices, 'retained_billing', v_billing);
end $$;

revoke all on function app_private.erasure_step_rank(text), app_private.has_open_cases(uuid) from public, anon, authenticated;
revoke all on function app_private.retained_row_guard(), app_private.retained_truncate_guard() from public, anon, authenticated;
revoke all on function public.erase_account_begin(uuid), public.erase_account_progress(uuid, text), public.erase_account_fail(uuid, text),
  public.erase_account_recheck(uuid), public.erase_account_cancel(uuid), public.erase_account_list_pending(integer, integer), public.erase_account_data(uuid), public.erase_account_finish(uuid),
  public.purge_expired_retention() from public, anon, authenticated;
grant execute on function public.erase_account_begin(uuid), public.erase_account_progress(uuid, text), public.erase_account_fail(uuid, text),
  public.erase_account_recheck(uuid), public.erase_account_cancel(uuid), public.erase_account_list_pending(integer, integer), public.erase_account_data(uuid), public.erase_account_finish(uuid),
  public.purge_expired_retention() to service_role;

-- ---------------------------------------------------------------------
-- Eventos tardíos de Stripe de un cliente ya borrado con una suscripción viva o un pago cobrado: no se ignoran en silencio, quedan
-- como discrepancia abierta para revisión humana (/admin/suscripciones/). No pertenecen a una ejecución de conciliación.
-- ---------------------------------------------------------------------
alter table public.billing_discrepancies alter column run_id drop not null;
alter table public.billing_discrepancies drop constraint billing_discrepancies_kind_check;
alter table public.billing_discrepancies add constraint billing_discrepancies_kind_check
  check (kind in ('state_mismatch', 'missing_local', 'orphan_local', 'erased_customer'));
