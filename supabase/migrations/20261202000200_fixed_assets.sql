-- =====================================================================
-- Registro de bienes amortizables (#28): fixed_assets.
--
-- Cada fila es un bien del inmovilizado afecto a la actividad (equipo, mobiliario, vehículo...) con lo necesario para que
-- el motor fiscal (packages/tax-engine, amortizacion.ts) calcule su cuadro de amortización: coste sin IVA deducible, fecha
-- de puesta en funcionamiento, tipo (grupo de la tabla), unidades, si es nuevo, porcentaje de afectación y las opciones
-- (libertad de amortización, coeficiente ×2, coeficiente elegido). El cuadro NO se guarda: se recalcula siempre, así que no
-- puede quedar desfasado respecto de la versión del motor.
--
-- Vínculo con la factura de compra (invoice_id, opcional): una factura vinculada a un bien deja de contar como gasto
-- corriente del IRPF (la amortización la sustituye) pero conserva su IVA. Una factura solo puede vincularse a un bien.
-- Si la factura se borra (solo los borradores se pueden borrar) el vínculo se pone a null.
--
-- Seguridad: RLS de titular para leer, crear, editar y borrar lo PROPIO, más la política restrictiva mfa_required de
-- 20261201000300 (con segundo factor verificado, solo con sesión aal2). La factura vinculada debe ser una factura RECIBIDA
-- del mismo titular. Tope de 500 bienes por titular (con bloqueo por titular para que dos altas a la vez no lo superen).
-- Los importes son céntimos enteros con el tope de 100 M€ del motor.
-- =====================================================================

create table public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  invoice_id uuid references public.invoices (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  kind text not null check (kind in ('equipos_informaticos', 'software', 'mobiliario', 'instalaciones', 'maquinaria', 'vehiculo', 'herramientas', 'edificio', 'otros')),
  in_service_date date not null check (in_service_date between date '2000-01-01' and date '2100-12-31'),
  -- Base imponible de la compra (sin IVA) y la parte del IVA que no se deduce (forma parte del coste).
  base_cents bigint not null check (base_cents between 1 and 10000000000),
  non_deductible_vat_cents bigint not null default 0 check (non_deductible_vat_cents between 0 and 10000000000),
  units integer not null default 1 check (units between 1 and 100000),
  is_new boolean not null default true,
  business_use_percent numeric(5, 2) not null default 100 check (business_use_percent between 0 and 100),
  free_depreciation boolean not null default true,
  double_coefficient boolean not null default false,
  coefficient_percent numeric(5, 2) check (coefficient_percent > 0 and coefficient_percent <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index fixed_assets_invoice_uidx on public.fixed_assets (owner_id, invoice_id) where invoice_id is not null;
create index fixed_assets_owner_idx on public.fixed_assets (owner_id, in_service_date);
create trigger fixed_assets_updated before update on public.fixed_assets for each row execute function public.set_updated_at();

-- Tope de bienes por titular. El bloqueo asesor serializa las altas del mismo titular.
create or replace function app_private.fixed_assets_limit() returns trigger
language plpgsql volatile set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text, 2026120202));
  if (select count(*) from public.fixed_assets where owner_id = new.owner_id) >= 500 then
    raise exception 'fixed_assets_limit' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function app_private.fixed_assets_limit() from public, anon, authenticated;
create trigger fixed_assets_limit before insert on public.fixed_assets for each row execute function app_private.fixed_assets_limit();

alter table public.fixed_assets enable row level security;
create policy fixed_assets_select on public.fixed_assets for select to authenticated using (owner_id = auth.uid());
create policy fixed_assets_insert on public.fixed_assets for insert to authenticated
  with check (
    owner_id = auth.uid()
    and (invoice_id is null or exists (select 1 from public.invoices i where i.id = invoice_id and i.owner_id = auth.uid() and i.direction = 'received'))
  );
create policy fixed_assets_update on public.fixed_assets for update to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and (invoice_id is null or exists (select 1 from public.invoices i where i.id = invoice_id and i.owner_id = auth.uid() and i.direction = 'received'))
  );
create policy fixed_assets_delete on public.fixed_assets for delete to authenticated using (owner_id = auth.uid());
create policy mfa_required on public.fixed_assets as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));
revoke all on public.fixed_assets from anon, authenticated;
-- Grants por columna (como en core.sql): el cliente no escribe id, created_at ni updated_at (los pone la base de datos) y
-- tampoco cambia el titular de un bien existente.
grant select, delete on public.fixed_assets to authenticated;
grant insert (owner_id, invoice_id, name, kind, in_service_date, base_cents, non_deductible_vat_cents, units, is_new,
  business_use_percent, free_depreciation, double_coefficient, coefficient_percent) on public.fixed_assets to authenticated;
grant update (invoice_id, name, kind, in_service_date, base_cents, non_deductible_vat_cents, units, is_new,
  business_use_percent, free_depreciation, double_coefficient, coefficient_percent) on public.fixed_assets to authenticated;
grant all on public.fixed_assets to service_role;
