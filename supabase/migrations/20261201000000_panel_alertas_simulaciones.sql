-- ---------------------------------------------------------------------
-- Panel «tu dinero frente a Hacienda», alertas personalizadas y simulaciones guardadas.
-- NO aplicada en ningún proyecto (aún no existe el proyecto Supabase): se revisa y se aplica junto con
-- la migración core. Mantiene el modelo de seguridad de core: RLS por titular, GRANT explícito por
-- columna y topes de tamaño y de filas por usuario.
-- ---------------------------------------------------------------------

-- 1. Base de cotización del RETA elegida por el cliente (€/mes). Alimenta el aviso de regularización
--    de la cuota. Opcional: sin ella el panel solo invita a indicarla.
alter table public.profiles
  add column reta_base_monthly numeric(8, 2) check (reta_base_monthly is null or reta_base_monthly between 300 and 10000);
grant update (reta_base_monthly) on public.profiles to authenticated;

-- 2. Alertas por plazo: «avísame N días antes» del modelo. Una por modelo y usuario. Solo dentro de la
--    app (y en el .ics con VALARM): no se envía ningún mensaje.
create table public.deadline_alerts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  -- Número de modelo del calendario fiscal (303, 130, 111, 115, 349, 390, 190, 180, 347, 100, 200, 202, 131...).
  model text not null check (model ~ '^[0-9]{3}$'),
  days_before smallint not null check (days_before between 0 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, model)
);
create trigger deadline_alerts_updated before update on public.deadline_alerts for each row execute function public.set_updated_at();

-- 3. Tope de filas por usuario: evita que una cuenta llene la base con registros baratos de crear.
create or replace function app_private.limit_rows_per_owner() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_max int := tg_argv[0]::int;
  v_count int;
begin
  execute format('select count(*) from public.%I where owner_id = $1', tg_table_name) into v_count using new.owner_id;
  if v_count >= v_max then
    raise exception '%: limit of % rows per owner reached', tg_table_name, v_max using errcode = '54000';
  end if;
  return new;
end $$;
revoke all on function app_private.limit_rows_per_owner() from public, anon, authenticated;

create trigger deadline_alerts_limit before insert on public.deadline_alerts for each row execute function app_private.limit_rows_per_owner('30');
create trigger simulations_limit before insert on public.simulations for each row execute function app_private.limit_rows_per_owner('100');

-- 4. RLS y GRANT explícito. `simulations` ya tiene RLS (simulations_own) y GRANT en la migración core.
alter table public.deadline_alerts enable row level security;
create policy deadline_alerts_own on public.deadline_alerts for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, delete on public.deadline_alerts to authenticated;
grant insert (owner_id, model, days_before) on public.deadline_alerts to authenticated;
grant update (days_before) on public.deadline_alerts to authenticated;
grant all on public.deadline_alerts to service_role;
