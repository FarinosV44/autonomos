-- =====================================================================
-- Solicitudes del servicio profesional «Con asesor» y de los servicios del catálogo (/con-asesor/).
-- NO aplicada en ningún proyecto: se revisa y se aplica junto con las demás.
--
-- Quién ve qué:
--  * Nadie desde el navegador: RLS activada y SIN políticas; sin GRANT para anon ni authenticated. Ni un admin con MFA
--    puede leer la tabla desde el cliente.
--  * El servidor guarda la solicitud con service_role mediante advisory_request_create (límite por correo y global,
--    atómico) y el backoffice la lee y la actualiza con funciones que SOLO puede ejecutar service_role, después de
--    requireAdmin(); cada cambio deja su fila en admin_audit_log en la misma transacción.
--
-- Retención (política de privacidad, apartado «Solicitudes del servicio profesional»):
--  * Solicitudes que no terminan en encargo (nueva, contactada, encargo_enviado, descartada): se borran 12 meses
--    después de su última actualización (advisory_requests_purge, que también se llama en cada alta).
--  * Activas: se conservan mientras dure el encargo. Los datos del encargo los custodia Praetoria Abogados en su
--    expediente según sus obligaciones profesionales (pendiente de confirmar plazos: docs/LEGAL-REVIEW.md).
--
-- Cobro: el plan «Con asesor» no pasa por el checkout automático. El admin puede guardar el enlace de pago de Stripe
-- (Payment Link) que envía con la hoja de encargo; aquí solo se guarda la URL (https://buy.stripe.com/...). No se crea
-- ningún cobro desde la base de datos.
-- =====================================================================
create table public.advisory_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  tier text not null check (tier in ('esencial', 'completo', 'avanzado', 'sin_decidir')),
  -- Servicio del catálogo (src/content/services.ts) o null = el plan «Con asesor».
  service_id text check (service_id ~ '^[a-z0-9-]{1,60}$'),
  name text not null check (length(name) between 2 and 120),
  email text not null check (length(email) between 3 and 254 and email = lower(email) and position('@' in email) > 1),
  phone text check (length(phone) between 6 and 30),
  tax_id text check (tax_id ~ '^[0-9A-Z]{9}$'),
  message text not null check (length(message) between 15 and 2000),
  -- Consentimiento informado (texto versionado en src/lib/advisory-request.ts).
  consent_version text not null check (consent_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  consent_at timestamptz not null default now(),
  status text not null default 'nueva' check (status in ('nueva', 'contactada', 'encargo_enviado', 'activa', 'descartada')),
  -- Enlace de pago de Stripe que pondrá el admin (sin activar cobros desde aquí).
  payment_link text check (payment_link ~ '^https://(buy|checkout)\.stripe\.com/[A-Za-z0-9_/=-]{1,200}$'),
  admin_note text check (length(admin_note) <= 2000),
  -- Resultado de los avisos por correo (el contenido no se guarda).
  notified_at timestamptz,
  acknowledged_at timestamptz
);
create index advisory_requests_created_idx on public.advisory_requests (created_at desc, id desc);
create index advisory_requests_status_idx on public.advisory_requests (status, created_at desc);
create index advisory_requests_email_idx on public.advisory_requests (email, created_at desc);

alter table public.advisory_requests enable row level security;
-- Sin políticas: denegado para anon y authenticated. Solo service_role (que salta RLS) y con permisos mínimos.
revoke all on public.advisory_requests from public, anon, authenticated, service_role;
grant select on public.advisory_requests to service_role;
grant update (notified_at, acknowledged_at) on public.advisory_requests to service_role;

-- ---------------------------------------------------------------------
-- Purga por retención (también se ejecuta en cada alta).
-- ---------------------------------------------------------------------
create or replace function public.advisory_requests_purge() returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v integer;
begin
  perform app_private.require_service_role();
  delete from public.advisory_requests where status <> 'activa' and updated_at < now() - interval '12 months';
  get diagnostics v = row_count;
  return v;
end $$;
revoke all on function public.advisory_requests_purge() from public, anon, authenticated;
grant execute on function public.advisory_requests_purge() to service_role;

-- ---------------------------------------------------------------------
-- Alta con límite: hasta p_per_email solicitudes por correo en 24 h y p_global en total en 24 h. Atómica: un cerrojo
-- de transacción por correo y otro global evitan que dos envíos simultáneos se salten el límite.
-- Devuelve outcome 'created' (con su id), 'limited_email' o 'limited_global'.
-- ---------------------------------------------------------------------
create or replace function public.advisory_request_create(
  p_tier text,
  p_service_id text,
  p_name text,
  p_email text,
  p_phone text,
  p_tax_id text,
  p_message text,
  p_consent_version text,
  p_per_email integer default 3,
  p_global integer default 200
) returns table (id uuid, outcome text)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_per_email integer := least(greatest(coalesce(p_per_email, 3), 1), 10);
  v_global integer := least(greatest(coalesce(p_global, 200), 1), 1000);
  v_id uuid;
begin
  perform app_private.require_service_role();
  perform pg_advisory_xact_lock(hashtext('advisory_requests:global'));
  perform pg_advisory_xact_lock(hashtext('advisory_requests:' || v_email));
  delete from public.advisory_requests r where r.status <> 'activa' and r.updated_at < now() - interval '12 months';
  if (select count(*) from public.advisory_requests r where r.created_at > now() - interval '24 hours') >= v_global then
    return query select null::uuid, 'limited_global'::text;
    return;
  end if;
  if (select count(*) from public.advisory_requests r where r.email = v_email and r.created_at > now() - interval '24 hours') >= v_per_email then
    return query select null::uuid, 'limited_email'::text;
    return;
  end if;
  insert into public.advisory_requests (tier, service_id, name, email, phone, tax_id, message, consent_version)
  values (p_tier, nullif(p_service_id, ''), btrim(p_name), v_email, nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_tax_id, '')), ''), btrim(p_message), p_consent_version)
  returning advisory_requests.id into v_id;
  return query select v_id, 'created'::text;
end $$;
revoke all on function public.advisory_request_create(text, text, text, text, text, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.advisory_request_create(text, text, text, text, text, text, text, text, integer, integer) to service_role;

-- ---------------------------------------------------------------------
-- Backoffice: listado (paginación por clave, sin OFFSET), ficha y cambio de estado/enlace de pago/nota.
-- ---------------------------------------------------------------------
create or replace function public.admin_list_advisory_requests(
  p_status text default null,
  p_search text default null,
  p_after_created timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 50
) returns table (id uuid, created_at timestamptz, updated_at timestamptz, tier text, service_id text, name text, email text, status text, has_payment_link boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_search text := nullif(lower(left(btrim(coalesce(p_search, '')), 100)), '');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 201);
begin
  perform app_private.require_service_role();
  if p_status is not null and p_status not in ('nueva', 'contactada', 'encargo_enviado', 'activa', 'descartada') then
    raise exception 'estado no válido';
  end if;
  return query
  select r.id, r.created_at, r.updated_at, r.tier, r.service_id, r.name, r.email, r.status, r.payment_link is not null
  from public.advisory_requests r
  where (p_status is null or r.status = p_status)
    and (v_search is null or position(v_search in lower(r.name)) > 0 or position(v_search in r.email) > 0 or r.id::text = v_search)
    and (p_after_created is null or (r.created_at, r.id) < (p_after_created, coalesce(p_after_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by r.created_at desc, r.id desc
  limit v_limit;
end $$;

create or replace function public.admin_advisory_request_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  perform app_private.require_service_role();
  select to_jsonb(r) into v from public.advisory_requests r where r.id = p_id;
  return v;
end $$;

create or replace function public.admin_update_advisory_request(
  p_id uuid,
  p_admin uuid,
  p_admin_email text,
  p_status text,
  p_payment_link text,
  p_note text
) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_before text;
  v_link text := nullif(btrim(coalesce(p_payment_link, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform app_private.require_service_role();
  if p_status not in ('nueva', 'contactada', 'encargo_enviado', 'activa', 'descartada') then
    raise exception 'estado no válido';
  end if;
  if not exists (select 1 from public.staff s where s.user_id = p_admin and s.role = 'admin' and s.active) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select r.status into v_before from public.advisory_requests r where r.id = p_id for update;
  if v_before is null then
    return false;
  end if;
  update public.advisory_requests
     set status = p_status, payment_link = v_link, admin_note = v_note, updated_at = now()
   where id = p_id;
  -- Auditoría en la misma transacción. Solo metadatos: nunca el enlace ni la nota.
  insert into public.admin_audit_log (admin_id, admin_email, action, path, target_id, meta)
  values (p_admin, left(p_admin_email, 320), 'advisory.update', '/admin/solicitudes/' || p_id::text || '/', p_id::text,
          jsonb_build_object('from', v_before, 'to', p_status, 'payment_link', v_link is not null, 'note_chars', coalesce(length(v_note), 0)));
  return true;
end $$;

revoke all on function public.admin_list_advisory_requests(text, text, timestamptz, uuid, integer) from public, anon, authenticated;
revoke all on function public.admin_advisory_request_detail(uuid) from public, anon, authenticated;
revoke all on function public.admin_update_advisory_request(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_list_advisory_requests(text, text, timestamptz, uuid, integer) to service_role;
grant execute on function public.admin_advisory_request_detail(uuid) to service_role;
grant execute on function public.admin_update_advisory_request(uuid, uuid, text, text, text, text) to service_role;
