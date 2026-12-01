-- =====================================================================
-- Backoffice /admin · «Consultas» (expedientes de soporte abiertos por el cliente o por el asistente fiscal).
-- NO aplicada en ningún proyecto: se revisa y se aplica junto con las demás.
--
-- Mismo modelo que 20261201000000_admin_backoffice.sql: las lecturas y la respuesta son funciones SQL que SOLO puede
-- ejecutar service_role (sin EXECUTE para PUBLIC, anon ni authenticated; además comprueban el rol del JWT). El servidor las
-- llama únicamente tras superar requireAdmin() y deja una fila en admin_audit_log.
--
-- El envío del correo NO está implementado: la respuesta del admin se guarda como case_message con email_status
-- 'pending' («pendiente de enviar por correo»); el cliente la ve ya en su área privada (messages_select de core).
--
-- Nada de tablas nuevas: case_messages y cases ya tienen RLS de titular y la política restrictiva mfa_required
-- (20261201000300). Las columnas nuevas no tienen GRANT de INSERT/UPDATE para authenticated (el cliente solo inserta
-- case_id, author_id y body), así que un cliente no puede marcar ni falsear el estado del correo.
-- =====================================================================
alter table public.case_messages
  add column email_status text not null default 'not_applicable' check (email_status in ('not_applicable', 'pending', 'sent')),
  add column emailed_at timestamptz;

-- Listado: paginación por clave (updated_at, id) sin OFFSET. Sin datos fiscales; el cuerpo de los mensajes solo en la ficha.
create or replace function public.admin_list_cases(
  p_status text default null,
  p_search text default null,
  p_after_updated timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 50
) returns table (
  id uuid, title text, status text, service_id text, client_id uuid, client_email text, client_name text,
  created_at timestamptz, updated_at timestamptz, messages bigint, awaiting_reply boolean, email_pending boolean
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_search text := nullif(lower(left(trim(coalesce(p_search, '')), 100)), '');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 201);
begin
  perform app_private.require_service_role();
  if p_status is not null and p_status not in ('requested', 'quoted', 'accepted', 'in_progress', 'waiting_client', 'closed', 'cancelled') then
    raise exception 'estado no válido';
  end if;
  return query
  select c.id, c.title, c.status, c.service_id, c.client_id, u.email::text, p.full_name, c.created_at, c.updated_at,
         (select count(*) from public.case_messages m where m.case_id = c.id),
         -- Espera respuesta: el último mensaje es del cliente y el expediente sigue abierto.
         (c.status not in ('closed', 'cancelled') and coalesce((
            select m.author_id = c.client_id from public.case_messages m where m.case_id = c.id order by m.created_at desc, m.id desc limit 1), false)),
         exists (select 1 from public.case_messages m where m.case_id = c.id and m.email_status = 'pending')
  from public.cases c
  left join public.profiles p on p.id = c.client_id
  left join auth.users u on u.id = c.client_id
  where (p_status is null or c.status = p_status)
    and (v_search is null
         or position(v_search in lower(c.title)) > 0
         or position(v_search in lower(coalesce(u.email, ''))) > 0
         or c.id::text = v_search)
    and (p_after_updated is null or (c.updated_at, c.id) < (p_after_updated, coalesce(p_after_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by c.updated_at desc, c.id desc
  limit v_limit;
end $$;

-- Ficha: el expediente, quién lo abrió y sus mensajes (hasta 500, de más antiguo a más reciente).
create or replace function public.admin_case_detail(p_case uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v jsonb;
begin
  perform app_private.require_service_role();
  select jsonb_build_object(
    'id', c.id,
    'title', c.title,
    'status', c.status,
    'service_id', c.service_id,
    'client_id', c.client_id,
    'client_email', u.email,
    'client_name', p.full_name,
    'assigned_to', c.assigned_to,
    'created_at', c.created_at,
    'updated_at', c.updated_at,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'from_staff', t.author_id <> c.client_id, 'author_id', t.author_id, 'body', t.body,
               'created_at', t.created_at, 'email_status', t.email_status, 'emailed_at', t.emailed_at)
             order by t.created_at, t.id)
      from (select m.* from public.case_messages m where m.case_id = c.id order by m.created_at, m.id limit 500) t), '[]'::jsonb)
  ) into v
  from public.cases c
  left join public.profiles p on p.id = c.client_id
  left join auth.users u on u.id = c.client_id
  where c.id = p_case;
  return v;
end $$;

-- Respuesta del admin: un case_message del admin con correo pendiente y, opcionalmente, el nuevo estado.
-- Sin estado indicado el expediente pasa a «esperando al cliente». No se responde en un expediente cerrado o cancelado.
create or replace function public.admin_reply_case(p_case uuid, p_admin uuid, p_body text, p_status text default null, p_admin_email text default null) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_status text := coalesce(p_status, 'waiting_client');
  v_current text;
  v_message uuid;
begin
  perform app_private.require_service_role();
  if v_status not in ('in_progress', 'waiting_client', 'closed') then
    raise exception 'estado no válido';
  end if;
  if p_body is null or length(btrim(p_body)) = 0 or length(p_body) > 10000 then
    raise exception 'mensaje no válido';
  end if;
  if not exists (select 1 from public.staff s where s.user_id = p_admin and s.role = 'admin' and s.active) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select c.status into v_current from public.cases c where c.id = p_case for update;
  if v_current is null then
    raise exception 'expediente no encontrado';
  end if;
  if v_current in ('closed', 'cancelled') then
    raise exception 'expediente cerrado';
  end if;
  insert into public.case_messages (case_id, author_id, body, email_status)
  values (p_case, p_admin, btrim(p_body), 'pending') returning id into v_message;
  update public.cases set status = v_status, updated_at = now() where id = p_case;
  -- Auditoría en la MISMA transacción que el mensaje (solo metadatos: nº de caracteres y estado, nunca el texto):
  -- o quedan las dos filas o ninguna; una respuesta sin rastro no es posible.
  insert into public.admin_audit_log (admin_id, admin_email, action, path, target_id, meta)
  values (p_admin, left(p_admin_email, 320), 'case.reply', '/admin/consultas/' || p_case::text || '/', p_case::text,
          jsonb_build_object('chars', length(btrim(p_body)), 'status', v_status));
  return v_message;
end $$;

-- Marca una respuesta como enviada por correo (a mano, fuera de la aplicación: el envío automático no está implementado).
create or replace function public.admin_mark_message_emailed(p_message uuid) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_rows integer;
begin
  perform app_private.require_service_role();
  update public.case_messages set email_status = 'sent', emailed_at = now() where id = p_message and email_status = 'pending';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end $$;

revoke all on function public.admin_list_cases(text, text, timestamptz, uuid, integer) from public, anon, authenticated;
revoke all on function public.admin_case_detail(uuid) from public, anon, authenticated;
revoke all on function public.admin_reply_case(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_mark_message_emailed(uuid) from public, anon, authenticated;
grant execute on function public.admin_list_cases(text, text, timestamptz, uuid, integer) to service_role;
grant execute on function public.admin_case_detail(uuid) to service_role;
grant execute on function public.admin_reply_case(uuid, uuid, text, text, text) to service_role;
grant execute on function public.admin_mark_message_emailed(uuid) to service_role;
