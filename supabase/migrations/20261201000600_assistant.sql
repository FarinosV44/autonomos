-- =====================================================================
-- Asistente fiscal (F8): conversaciones, mensajes, registro de consumo y cupo mensual
--
-- 1. assistant_conversations / assistant_messages: el titular las LEE y BORRA (RLS por owner_id). Las altas las hace
--    el servidor con service_role tras comprobar la sesión (src/server/assistant/store.ts), así que nadie puede
--    escribir a mano un mensaje «del asistente» ni unas fuentes con enlaces arbitrarios.
-- 2. assistant_usage: tokens por respuesta (entrada, lectura y escritura de caché, salida) para controlar el coste.
--    Sin contenido de los mensajes. Solo service_role escribe; solo administración lee. Al borrar la cuenta, la fila
--    queda sin titular (coste agregado, sin datos personales).
-- 3. assistant_consume_message / assistant_refund_message: cupo mensual ATÓMICO en usage_counters (solo service_role).
-- 4. Segundo factor: misma política restrictiva que el resto de tablas de cliente (20261201000300).
-- 5. profiles.assistant_notice_accepted_at: el usuario reconoce en SERVIDOR el aviso de privacidad del asistente
--    (Anthropic como encargado) con accept_assistant_notice(); /api/asistente lo exige. Sin GRANT de UPDATE sobre la
--    columna: solo se fija con la función (hora del servidor, sesión aal2 si hay segundo factor).
-- 6. assistant_conversations.effort: esfuerzo fijado al crear la conversación (no cambia: preserva la caché).
-- =====================================================================

create table public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  effort text not null default 'medium' check (effort in ('low', 'medium')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);
create index assistant_conversations_owner_idx on public.assistant_conversations (owner_id, updated_at desc);
create trigger assistant_conversations_updated before update on public.assistant_conversations
  for each row execute function public.set_updated_at();

create table public.assistant_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null,
  owner_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (length(content) between 1 and 20000),
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array' and jsonb_array_length(sources) <= 12),
  status text not null default 'ok' check (status in ('ok', 'refusal', 'truncated', 'error')),
  created_at timestamptz not null default now(),
  -- El mensaje siempre pertenece al titular de su conversación.
  foreign key (conversation_id, owner_id) references public.assistant_conversations (id, owner_id) on delete cascade
);
create index assistant_messages_conversation_idx on public.assistant_messages (conversation_id, id);

create table public.assistant_usage (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete set null,
  conversation_id uuid references public.assistant_conversations (id) on delete set null,
  model text not null check (length(model) between 1 and 80),
  effort text not null check (effort in ('low', 'medium', 'high')),
  api_calls smallint not null check (api_calls between 0 and 20),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  cache_read_input_tokens integer not null default 0 check (cache_read_input_tokens >= 0),
  cache_creation_input_tokens integer not null default 0 check (cache_creation_input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  stop_reason text check (length(stop_reason) <= 40),
  fallback boolean not null default false,
  status text not null check (status in ('ok', 'refusal', 'truncated', 'error')),
  created_at timestamptz not null default now()
);
create index assistant_usage_created_idx on public.assistant_usage (created_at desc);
create index assistant_usage_user_idx on public.assistant_usage (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- RLS y GRANT explícito (Supabase concede ALL por defecto: se revoca primero)
-- ---------------------------------------------------------------------
alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;
alter table public.assistant_usage enable row level security;

revoke all on public.assistant_conversations, public.assistant_messages, public.assistant_usage from anon, authenticated;

create policy assistant_conversations_select on public.assistant_conversations for select to authenticated using (owner_id = auth.uid());
create policy assistant_conversations_delete on public.assistant_conversations for delete to authenticated using (owner_id = auth.uid());
create policy assistant_messages_select on public.assistant_messages for select to authenticated using (owner_id = auth.uid());
create policy assistant_usage_admin_select on public.assistant_usage for select to authenticated using (app_private.is_admin());

grant select, delete on public.assistant_conversations to authenticated;
grant select on public.assistant_messages to authenticated;
grant select on public.assistant_usage to authenticated;
grant all on public.assistant_conversations, public.assistant_messages, public.assistant_usage to service_role;

do $$
declare
  t text;
begin
  foreach t in array array['assistant_conversations', 'assistant_messages', 'assistant_usage']
  loop
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Cupo mensual de mensajes (usage_counters, métrica assistant_messages; periodo AAAA-MM en hora de Madrid)
-- Devuelve los mensajes que quedan tras consumir uno, o -1 si ya no quedaban (y entonces no consume nada).
-- El INSERT ... ON CONFLICT ... WHERE bloquea la fila: dos peticiones simultáneas no superan el límite.
-- ---------------------------------------------------------------------
create or replace function public.assistant_consume_message(p_user uuid, p_limit integer) returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_period constant text := to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM');
  v_value bigint;
begin
  perform app_private.require_service_role();
  if p_user is null or p_limit is null or p_limit < 0 or p_limit > 100000 then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;
  if p_limit = 0 then
    return -1;
  end if;
  insert into public.usage_counters as u (user_id, period, metric, value)
  values (p_user, v_period, 'assistant_messages', 1)
  on conflict (user_id, period, metric) do update set value = u.value + 1 where u.value < p_limit
  returning u.value into v_value;
  if v_value is null then
    return -1;
  end if;
  return (p_limit - v_value)::integer;
end $$;
revoke all on function public.assistant_consume_message(uuid, integer) from public, anon, authenticated;
grant execute on function public.assistant_consume_message(uuid, integer) to service_role;

-- Devuelve el mensaje consumido cuando el proveedor de IA falla antes de responder (nunca baja de cero).
create or replace function public.assistant_refund_message(p_user uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  update public.usage_counters
     set value = greatest(value - 1, 0)
   where user_id = p_user
     and period = to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM')
     and metric = 'assistant_messages';
end $$;
revoke all on function public.assistant_refund_message(uuid) from public, anon, authenticated;
grant execute on function public.assistant_refund_message(uuid) to service_role;

-- ---------------------------------------------------------------------
-- Aviso de privacidad del asistente: reconocimiento guardado en servidor (no basta el almacenamiento del navegador)
-- ---------------------------------------------------------------------
alter table public.profiles add column assistant_notice_accepted_at timestamptz;

create or replace function public.accept_assistant_notice() returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  -- Con segundo factor activado, solo con sesión aal2 (igual que las políticas RLS de las tablas de cliente).
  if not app_private.mfa_ok() then
    return false;
  end if;
  update public.profiles
     set assistant_notice_accepted_at = coalesce(assistant_notice_accepted_at, now())
   where id = auth.uid();
  return found;
end $$;
revoke all on function public.accept_assistant_notice() from public, anon;
grant execute on function public.accept_assistant_notice() to authenticated;
