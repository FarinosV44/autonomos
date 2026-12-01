-- =====================================================================
-- Expedientes: límite diario ATÓMICO de altas del propio cliente y alta con mensaje en una sola transacción
--
-- 1. cases_insert_client (20261130000000) dejaba a un cliente abrir expedientes sin límite. El disparador
--    app_private.cases_client_daily_limit cuenta, bajo un bloqueo consultivo por cliente, las altas de las últimas
--    24 horas y rechaza la cuarta (errcode P0001, mensaje case_daily_limit). Vale para CUALQUIER camino del cliente
--    (INSERT directo con RLS o la función de abajo); las altas del personal o del servidor (service_role) no cuentan.
--    El tope (3) coincide con MAX_CASES_PER_DAY de src/server/assistant/tools.ts (lo comprueba una prueba).
-- 2. open_client_case(servicio, título, mensaje): expediente y primer mensaje juntos o nada. SECURITY INVOKER: se
--    aplican RLS (también la de segundo factor), los GRANT por columna y el disparador del límite.
-- =====================================================================

create or replace function app_private.cases_client_daily_limit() returns trigger
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_count integer;
begin
  if auth.uid() is null or new.client_id is distinct from auth.uid() then
    return new;
  end if;
  -- Dos altas simultáneas del mismo cliente se ponen en fila: la segunda cuenta ya la primera.
  perform pg_advisory_xact_lock(hashtextextended(new.client_id::text, 7001));
  select count(*) into v_count
    from public.cases
   where client_id = new.client_id
     and created_at > clock_timestamp() - make_interval(hours => 24);
  if v_count >= 3 then
    raise exception 'case_daily_limit' using errcode = 'P0001', hint = 'Como mucho 3 expedientes al día por cliente';
  end if;
  return new;
end $$;
revoke all on function app_private.cases_client_daily_limit() from public, anon, authenticated;

drop trigger if exists cases_client_daily_limit on public.cases;
create trigger cases_client_daily_limit before insert on public.cases
  for each row execute function app_private.cases_client_daily_limit();

create or replace function public.open_client_case(p_service_id text, p_title text, p_body text) returns uuid
language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare
  v_case uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  insert into public.cases (client_id, service_id, title) values (auth.uid(), p_service_id, p_title) returning id into v_case;
  insert into public.case_messages (case_id, author_id, body) values (v_case, auth.uid(), p_body);
  return v_case;
end $$;
revoke all on function public.open_client_case(text, text, text) from public, anon;
grant execute on function public.open_client_case(text, text, text) to authenticated;
