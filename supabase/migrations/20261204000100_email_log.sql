-- =====================================================================
-- Correos automáticos de servicio y seguridad (docs/EMAIL.md).
--
-- 1. email_log: un registro por correo que la app decide enviar (bienvenida, aviso de inicio de sesión, contraseña cambiada,
--    verificación en dos pasos activada o desactivada, certificado VERI*FACTU guardado o retirado). Solo el tipo, el titular,
--    una clave de idempotencia, el estado, las fechas y el id que devuelve Resend: nunca el destinatario, el asunto ni el
--    contenido. Sirve para que la bienvenida salga una sola vez y para limitar los avisos (p. ej. uno de inicio de sesión
--    cada 10 minutos).
-- 2. email_log_claim (solo service_role): reserva el envío de forma atómica (bloqueo por titular durante la transacción):
--      - 'duplicate'  si la clave ya existe (salvo un intento fallido, o uno colgado más de 15 minutos, que se reintenta
--                     hasta p_max_attempts veces);
--      - 'suppressed' si en la ventana p_window_seconds ya hay un correo de alguno de los tipos p_quiet_kinds para ese
--                     titular, o si ese titular ya llegó al tope diario (24 h) de ese tipo (p_daily_max, por defecto 20 y
--                     nunca más de 50). Queda registrado, así la misma clave no vuelve a evaluarse;
--      - 'claimed'    en otro caso (estado 'pending'). El servidor anota después 'sent' (con el id de Resend) o 'failed'.
--
--    Devuelve también la fecha de la reserva: el contenido del correo usa esa fecha, igual en cada reintento.
-- 3. Conservación: 12 meses. Cada reserva purga un lote de filas más antiguas (de cualquier titular) y email_log_purge (solo
--    service_role) purga todo lo vencido; además se borra con la cuenta (on delete cascade).
--
-- Seguridad: el titular solo LEE lo suyo (y con segundo factor, política restrictiva mfa_required como el resto de tablas de
-- cliente). Nadie más que service_role escribe, y solo por la función y las columnas de resultado.
-- =====================================================================

create table public.email_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in (
    'welcome', 'login_alert', 'password_changed', 'mfa_enabled', 'mfa_disabled',
    'verifactu_certificate_saved', 'verifactu_certificate_removed'
  )),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'suppressed')),
  attempts smallint not null default 1 check (attempts between 0 and 10),
  provider_id text check (provider_id is null or char_length(provider_id) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint email_log_dedupe unique (user_id, dedupe_key)
);
create index email_log_user_kind_idx on public.email_log (user_id, kind, created_at desc);

alter table public.email_log enable row level security;
create policy email_log_select on public.email_log for select to authenticated using (user_id = auth.uid());
create policy mfa_required on public.email_log as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));

revoke all on public.email_log from public, anon, authenticated, service_role;
grant select on public.email_log to authenticated;
grant select on public.email_log to service_role;
grant update (status, provider_id, sent_at, updated_at) on public.email_log to service_role;

create or replace function public.email_log_claim(
  p_user_id uuid,
  p_kind text,
  p_dedupe_key text,
  p_window_seconds integer default null,
  p_quiet_kinds text[] default null,
  p_max_attempts integer default 3,
  p_daily_max integer default null
) returns table (id uuid, outcome text, attempts integer, created_at timestamptz)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_row public.email_log%rowtype;
  v_daily_max integer := least(greatest(coalesce(p_daily_max, 20), 1), 50);
begin
  if p_user_id is null or p_kind is null or p_dedupe_key is null then
    raise exception 'email_log_claim: argumentos obligatorios' using errcode = '22004';
  end if;

  -- Conservación (12 meses): un lote acotado por llamada, sin esperar a filas bloqueadas por otra transacción.
  delete from public.email_log d
   where d.id in (select o.id from public.email_log o where o.created_at < now() - interval '12 months' limit 200 for update skip locked);

  -- Un titular a la vez: dos pestañas o dos peticiones simultáneas no pueden saltarse el límite.
  perform pg_advisory_xact_lock(hashtextextended('email_log:' || p_user_id::text, 0));

  select * into v_row from public.email_log l where l.user_id = p_user_id and l.dedupe_key = p_dedupe_key;
  if found then
    if v_row.attempts < p_max_attempts
       and (v_row.status = 'failed' or (v_row.status = 'pending' and v_row.updated_at < now() - interval '15 minutes')) then
      update public.email_log l set status = 'pending', attempts = l.attempts + 1, updated_at = now()
       where l.id = v_row.id returning l.attempts into v_row.attempts;
      return query select v_row.id, 'claimed'::text, v_row.attempts::integer, v_row.created_at;
    else
      return query select v_row.id, 'duplicate'::text, v_row.attempts::integer, v_row.created_at;
    end if;
    return;
  end if;

  if (p_window_seconds is not null and p_window_seconds > 0 and exists (
        select 1 from public.email_log l
         where l.user_id = p_user_id
           and l.kind = any (coalesce(p_quiet_kinds, array[p_kind]))
           and l.status in ('pending', 'sent')
           and l.created_at > now() - make_interval(secs => p_window_seconds)))
     or (select count(*) from public.email_log l
          where l.user_id = p_user_id and l.kind = p_kind and l.status in ('pending', 'sent', 'failed')
            and l.created_at > now() - interval '24 hours') >= v_daily_max then
    insert into public.email_log (user_id, kind, dedupe_key, status, attempts)
    values (p_user_id, p_kind, p_dedupe_key, 'suppressed', 0)
    returning * into v_row;
    return query select v_row.id, 'suppressed'::text, 0, v_row.created_at;
    return;
  end if;

  insert into public.email_log (user_id, kind, dedupe_key) values (p_user_id, p_kind, p_dedupe_key) returning * into v_row;
  return query select v_row.id, 'claimed'::text, v_row.attempts::integer, v_row.created_at;
end $$;
revoke all on function public.email_log_claim(uuid, text, text, integer, text[], integer, integer) from public, anon, authenticated;
grant execute on function public.email_log_claim(uuid, text, text, integer, text[], integer, integer) to service_role;

-- Purga todo lo de más de 12 meses (para una tarea programada; la reserva ya purga por lotes). Devuelve las filas borradas.
create or replace function public.email_log_purge() returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_n integer;
begin
  with d as (delete from public.email_log where created_at < now() - interval '12 months' returning 1) select count(*)::int into v_n from d;
  return v_n;
end $$;
revoke all on function public.email_log_purge() from public, anon, authenticated;
grant execute on function public.email_log_purge() to service_role;
