-- =====================================================================
-- Ingresos y gastos: edición con traza, revisión de gastos, cobros, retenciones soportadas por el cliente
-- (111 y 115) y columnas reservadas para un futuro emisor VeriFactu.
--
-- 1. invoices: vencimiento (`due_date`) para las facturas emitidas pendientes de cobro; clase de retención practicada
--    en facturas recibidas (`withholding_kind`: profesional → modelo 111; alquiler → modelo 115); y cuatro columnas
--    NULABLES reservadas para encadenar registros (`vf_*`). NADA las rellena todavía y el cliente no tiene permiso para
--    escribirlas (solo el servidor, el día que exista un emisor): ver docs/VERIFACTU-READY.md.
-- 2. profiles.home_office_percent: porcentaje de la vivienda afecto a la actividad (metros cuadrados dedicados / totales),
--    que usa el motor para sugerir el 30 % de los suministros de la vivienda (art. 30.2.5.ª b LIRPF).
-- 3. Una factura confirmada es inmutable para el cliente (invoices_guard solo deja anularla). Para CORREGIRLA o REVISAR su
--    deducibilidad se añaden dos funciones SECURITY DEFINER muy acotadas: comprueban titular, segundo factor (mfa_ok) y
--    una lista cerrada de campos; el disparador invoices_log_corrections sigue registrando cada cambio en
--    invoice_corrections con origen 'user' (auth.uid() es el titular también dentro de la función). Un cambio de
--    `direction`, `status`, `owner_id` o de las columnas vf_* es imposible por esta vía.
-- =====================================================================

alter table public.invoices
  add column due_date date,
  add column withholding_kind text check (withholding_kind in ('profesional', 'alquiler')),
  add column vf_hash text check (length(vf_hash) <= 128),
  add column vf_prev_hash text check (length(vf_prev_hash) <= 128),
  add column vf_chain_seq bigint check (vf_chain_seq >= 1),
  add column vf_generated_at timestamptz;

alter table public.invoices
  add constraint invoices_due_after_issue check (due_date is null or due_date >= issue_date),
  -- Una factura recibida con retención dice a qué modelo va (111 o 115); en las emitidas la retención la practica el cliente.
  add constraint invoices_received_withholding_kind check (direction = 'issued' or withholding_cents = 0 or withholding_kind is not null),
  add constraint invoices_withholding_kind_received check (withholding_kind is null or direction = 'received');

-- Cobros pendientes por vencimiento (listado «pendientes de cobro» y aviso de vencidas).
create index invoices_receivable_idx on public.invoices (owner_id, due_date)
  where direction = 'issued' and payment_status = 'pending' and status = 'confirmed';
-- Recuento de retenciones por trimestre (111 y 115).
create index invoices_withholding_idx on public.invoices (owner_id, issue_date)
  where direction = 'received' and withholding_kind is not null and status = 'confirmed';

-- El cliente puede dar de alta y (en borradores) editar las dos columnas nuevas; las vf_* no tienen concesión.
grant insert (due_date, withholding_kind) on public.invoices to authenticated;
grant update (due_date, withholding_kind) on public.invoices to authenticated;

alter table public.profiles add column home_office_percent numeric(5, 2) check (home_office_percent >= 0 and home_office_percent <= 100);
grant update (home_office_percent) on public.profiles to authenticated;

-- ---------------------------------------------------------------------
-- edit_invoice: corrige campos de una factura propia (borrador o confirmada). Parche JSON con lista cerrada de claves.
-- ---------------------------------------------------------------------
create or replace function public.edit_invoice(p_id uuid, p_patch jsonb) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_old public.invoices;
  v_new public.invoices;
  v_key text;
  v_allowed text[] := array['series', 'number', 'issue_date', 'counterparty_name', 'counterparty_tax_id', 'concept',
    'base_cents', 'vat_rate', 'vat_cents', 'withholding_rate', 'withholding_cents', 'withholding_kind', 'total_cents',
    'category', 'deductibility', 'deductible_share', 'payment_status', 'due_date'];
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not app_private.mfa_ok() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'patch must be a json object' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_patch) loop
    if not (v_key = any (v_allowed)) then
      raise exception 'field_not_editable: %', v_key using errcode = '22023';
    end if;
  end loop;

  select * into v_old from public.invoices where id = p_id and owner_id = auth.uid() for update;
  if not found then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;
  if v_old.status not in ('draft', 'confirmed') then
    raise exception 'invoice_not_editable' using errcode = '42501';
  end if;
  -- Una factura que ya forme parte de una cadena de registros (vf_hash) no se corrige: se rectifica con otra factura.
  if v_old.vf_hash is not null then
    raise exception 'invoice_emitted' using errcode = '42501';
  end if;

  v_new := jsonb_populate_record(v_old, p_patch);
  -- Solo se escriben las columnas de la lista cerrada, con los valores ya combinados.
  update public.invoices set
    series = v_new.series, number = v_new.number, issue_date = v_new.issue_date,
    counterparty_name = v_new.counterparty_name, counterparty_tax_id = v_new.counterparty_tax_id, concept = v_new.concept,
    base_cents = v_new.base_cents, vat_rate = v_new.vat_rate, vat_cents = v_new.vat_cents,
    withholding_rate = v_new.withholding_rate, withholding_cents = v_new.withholding_cents, withholding_kind = v_new.withholding_kind,
    total_cents = v_new.total_cents, category = v_new.category, deductibility = v_new.deductibility,
    deductible_share = v_new.deductible_share, payment_status = v_new.payment_status, due_date = v_new.due_date
   where id = p_id and owner_id = auth.uid();
end $$;
revoke all on function public.edit_invoice(uuid, jsonb) from public, anon;
grant execute on function public.edit_invoice(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- review_invoices: confirma o rechaza la deducibilidad de gastos propios, de uno en uno o en bloque (máx. 200).
-- p_items = [{ "id": uuid, "deductibility": "deductible"|"partial"|"not_deductible", "deductible_share": 1..99 | null }]
-- Devuelve cuántos gastos ha actualizado (los que no son del titular, no son gastos o están anulados no se tocan).
-- ---------------------------------------------------------------------
create or replace function public.review_invoices(p_items jsonb) returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_item jsonb;
  v_share numeric;
  v_kind text;
  v_count integer := 0;
  v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not app_private.mfa_ok() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'items must be a json array of at most 200 elements' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_kind := v_item ->> 'deductibility';
    if v_kind is null or v_kind not in ('deductible', 'partial', 'not_deductible') then
      raise exception 'invalid deductibility' using errcode = '22023';
    end if;
    v_share := case when v_kind = 'partial' then (v_item ->> 'deductible_share')::numeric else null end;
    if v_kind = 'partial' and (v_share is null or v_share <= 0 or v_share >= 100) then
      raise exception 'invalid deductible_share' using errcode = '22023';
    end if;
    update public.invoices
       set deductibility = v_kind, deductible_share = v_share
     where id = (v_item ->> 'id')::uuid and owner_id = auth.uid() and direction = 'received' and status in ('draft', 'confirmed');
    get diagnostics v_rows = row_count;
    v_count := v_count + v_rows;
  end loop;
  return v_count;
end $$;
revoke all on function public.review_invoices(jsonb) from public, anon;
grant execute on function public.review_invoices(jsonb) to authenticated;
