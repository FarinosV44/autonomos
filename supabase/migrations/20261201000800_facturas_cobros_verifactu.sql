-- =====================================================================
-- Ingresos y gastos: edición con traza, revisión de gastos, cobros, retenciones practicadas (111 y 115), porcentajes
-- de IRPF y de IVA por separado y columnas reservadas para un futuro emisor VeriFactu.
--
-- 1. invoices: vencimiento (`due_date`), fecha de pago o cobro (`payment_date`: en una factura recibida con retención decide
--    el trimestre del 111 o 115, art. 78.1 RIRPF), clase de retención practicada (`withholding_kind`: profesional → 111;
--    alquiler → 115), porcentaje de IVA deducible si difiere del del IRPF (`deductible_share_iva`) y cuatro columnas
--    NULABLES reservadas para encadenar registros (`vf_*`). NADA rellena las `vf_*` todavía y el cliente no tiene permiso
--    para escribirlas: ver docs/VERIFACTU-READY.md.
-- 2. profiles.home_office_percent: porcentaje de la vivienda afecto a la actividad (para el 30 % de los suministros,
--    art. 30.2.5.ª b LIRPF).
-- 3. Una factura confirmada es inmutable para el cliente (invoices_guard solo deja anularla). Para CORREGIRLA o REVISAR su
--    deducibilidad se añaden dos funciones SECURITY DEFINER muy acotadas: comprueban titular, segundo factor (mfa_ok) y
--    una lista cerrada de campos; el disparador invoices_log_corrections sigue registrando cada cambio en
--    invoice_corrections con origen 'user' (auth.uid() es el titular también dentro de la función). Reglas añadidas:
--      · en una factura EMITIDA confirmada solo cambian los datos de cobro (estado, vencimiento y fecha de cobro): el resto
--        exige una factura rectificativa;
--      · en una factura con registro encadenado (vf_hash) pasa lo mismo, y ni siquiera se puede anular;
--      · si el trimestre de la factura (antiguo o nuevo) tiene una presentación 303, 130, 111 o 115 en estado
--        «filed» o «receipt_received», no se corrige ni se anula ni se revisa.
-- =====================================================================

alter table public.invoices
  add column due_date date,
  add column payment_date date,
  add column withholding_kind text check (withholding_kind in ('profesional', 'alquiler')),
  add column deductible_share_iva numeric(5, 2) check (deductible_share_iva >= 0 and deductible_share_iva <= 100),
  add column vf_hash text check (length(vf_hash) <= 128),
  add column vf_prev_hash text check (length(vf_prev_hash) <= 128),
  add column vf_chain_seq bigint check (vf_chain_seq >= 1),
  add column vf_generated_at timestamptz;

alter table public.invoices
  add constraint invoices_due_after_issue check (due_date is null or due_date >= issue_date),
  -- Una factura recibida con retención dice a qué modelo va (111 o 115); en las emitidas la retención la practica el cliente.
  add constraint invoices_received_withholding_kind check (direction = 'issued' or withholding_cents = 0 or withholding_kind is not null),
  add constraint invoices_withholding_kind_received check (withholding_kind is null or direction = 'received'),
  -- Porcentaje de uso mixto: estrictamente entre 0 y 100 (ya redondeado a dos decimales: 99,999 se guardaría como 100,00 y falla)
  -- y obligatorio en «deducible en parte».
  add constraint invoices_share_range check (deductible_share is null or (deductible_share > 0 and deductible_share < 100)),
  add constraint invoices_partial_needs_share check (deductibility <> 'partial' or deductible_share is not null),
  add constraint invoices_share_iva_received check (deductible_share_iva is null or direction = 'received');

-- Cobros pendientes por vencimiento (listado «pendientes de cobro» y aviso de vencidas).
create index invoices_receivable_idx on public.invoices (owner_id, due_date)
  where direction = 'issued' and payment_status = 'pending' and status = 'confirmed';
-- Retenciones por trimestre (111 y 115).
create index invoices_withholding_idx on public.invoices (owner_id, issue_date)
  where direction = 'received' and withholding_kind is not null and status = 'confirmed';

-- El cliente puede dar de alta y (en borradores) editar las columnas nuevas; las vf_* no tienen concesión.
grant insert (due_date, payment_date, withholding_kind, deductible_share_iva) on public.invoices to authenticated;
grant update (due_date, payment_date, withholding_kind, deductible_share_iva) on public.invoices to authenticated;

alter table public.profiles add column home_office_percent numeric(5, 2) check (home_office_percent >= 0 and home_office_percent <= 100);
grant update (home_office_percent) on public.profiles to authenticated;

-- ---------------------------------------------------------------------
-- ¿Tiene ese trimestre una presentación ya hecha de 303, 130, 111 o 115? (period = '1T'..'4T')
-- ---------------------------------------------------------------------
create or replace function app_private.period_is_filed(p_owner uuid, p_date date) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_date is not null and p_owner = auth.uid() and exists (
    select 1 from public.tax_filings f
     where f.owner_id = p_owner
       and f.model in ('303', '130', '111', '115')
       and f.fiscal_year = extract(year from p_date)::int
       and f.period = extract(quarter from p_date)::int::text || 'T'
       and f.status in ('filed', 'receipt_received'))
$$;
revoke all on function app_private.period_is_filed(uuid, date) from public, anon, authenticated;
-- Solo responde por el propio titular (p_owner = auth.uid()): no sirve para sondear a otros clientes.
grant execute on function app_private.period_is_filed(uuid, date) to authenticated;

-- ---------------------------------------------------------------------
-- invoices_guard: ciclo de vida para el cliente (roles anon/authenticated) con las reglas nuevas.
--   borrador → borrador | confirmada;  confirmada → anulada (sin tocar nada más);  anulada: definitiva.
--   Una fila con registro encadenado (vf_hash) o de un trimestre ya presentado no se puede anular.
-- ---------------------------------------------------------------------
create or replace function app_private.invoices_guard() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if old.vf_hash is not null then
    raise exception 'invoice %: it belongs to a record chain and cannot be changed or voided by the client', old.id using errcode = '42501';
  end if;
  if old.status = 'draft' and new.status in ('draft', 'confirmed') then return new; end if;
  if old.status = 'confirmed' and new.status = 'void'
     and (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at') then
    if app_private.period_is_filed(old.owner_id, old.issue_date) then
      raise exception 'invoice %: its period has already been filed' , old.id using errcode = '42501';
    end if;
    return new;
  end if;
  raise exception 'invoice %: transition % -> % not allowed (confirmed invoices can only be voided)', old.id, old.status, new.status
    using errcode = '42501';
end $$;

-- ---------------------------------------------------------------------
-- edit_invoice: corrige campos de una factura propia. Parche JSON con lista cerrada de claves.
-- ---------------------------------------------------------------------
create or replace function public.edit_invoice(p_id uuid, p_patch jsonb) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_old public.invoices;
  v_new public.invoices;
  v_key text;
  v_allowed text[] := array['series', 'number', 'issue_date', 'counterparty_name', 'counterparty_tax_id', 'concept',
    'base_cents', 'vat_rate', 'vat_cents', 'withholding_rate', 'withholding_cents', 'withholding_kind', 'total_cents',
    'category', 'deductibility', 'deductible_share', 'deductible_share_iva', 'payment_status', 'due_date', 'payment_date'];
  -- Datos de cobro: no cambian ninguna cifra fiscal de una factura emitida.
  v_collection text[] := array['payment_status', 'due_date', 'payment_date'];
  v_only_collection boolean := true;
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
    if not (v_key = any (v_collection)) then
      v_only_collection := false;
    end if;
  end loop;

  select * into v_old from public.invoices where id = p_id and owner_id = auth.uid() for update;
  if not found then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;
  if v_old.status not in ('draft', 'confirmed') then
    raise exception 'invoice_not_editable' using errcode = '42501';
  end if;
  -- Una factura emitida y confirmada, o encadenada (vf_hash), no se corrige: se rectifica con otra factura.
  -- Solo se pueden actualizar los datos de cobro.
  if ((v_old.direction = 'issued' and v_old.status = 'confirmed') or v_old.vf_hash is not null) and not v_only_collection then
    raise exception 'issued_requires_rectification' using errcode = '42501';
  end if;

  v_new := jsonb_populate_record(v_old, p_patch);

  -- Trimestre ya presentado: las cifras de una factura confirmada no cambian (las de cobro de una emitida sí, no afectan a ningún modelo).
  if v_old.status = 'confirmed' and not (v_old.direction = 'issued' and v_only_collection) then
    if app_private.period_is_filed(v_old.owner_id, v_old.issue_date) or app_private.period_is_filed(v_old.owner_id, v_new.issue_date)
       or app_private.period_is_filed(v_old.owner_id, v_old.payment_date) or app_private.period_is_filed(v_old.owner_id, v_new.payment_date) then
      raise exception 'period_filed' using errcode = '42501';
    end if;
  end if;

  if v_new.deductibility = 'partial' and (v_new.deductible_share is null or v_new.deductible_share <= 0 or v_new.deductible_share >= 100) then
    raise exception 'invalid_deductible_share' using errcode = '22023';
  end if;
  if v_new.deductible_share is not null and (v_new.deductible_share <= 0 or v_new.deductible_share >= 100) then
    raise exception 'invalid_deductible_share' using errcode = '22023';
  end if;
  if v_new.deductible_share_iva is not null and (v_new.direction <> 'received' or v_new.deductible_share_iva < 0 or v_new.deductible_share_iva > 100) then
    raise exception 'invalid_deductible_share_iva' using errcode = '22023';
  end if;

  -- Solo se escriben las columnas de la lista cerrada, con los valores ya combinados.
  update public.invoices set
    series = v_new.series, number = v_new.number, issue_date = v_new.issue_date,
    counterparty_name = v_new.counterparty_name, counterparty_tax_id = v_new.counterparty_tax_id, concept = v_new.concept,
    base_cents = v_new.base_cents, vat_rate = v_new.vat_rate, vat_cents = v_new.vat_cents,
    withholding_rate = v_new.withholding_rate, withholding_cents = v_new.withholding_cents, withholding_kind = v_new.withholding_kind,
    total_cents = v_new.total_cents, category = v_new.category, deductibility = v_new.deductibility,
    deductible_share = v_new.deductible_share, deductible_share_iva = v_new.deductible_share_iva,
    payment_status = v_new.payment_status, due_date = v_new.due_date, payment_date = v_new.payment_date
   where id = p_id and owner_id = auth.uid();
end $$;
revoke all on function public.edit_invoice(uuid, jsonb) from public, anon;
grant execute on function public.edit_invoice(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- review_invoices: confirma o rechaza la deducibilidad de gastos propios POR REVISAR, de uno en uno o en bloque (máx. 200).
-- p_items = [{ "id": uuid, "deductibility": "deductible"|"partial"|"not_deductible",
--              "deductible_share": 0..100 exclusivo | null, "deductible_share_iva": 0..100 | null }]
-- Solo toca gastos del titular con deductibility = 'pending_review' y trimestre no presentado; el resto se ignora.
-- Devuelve cuántos gastos ha actualizado.
-- ---------------------------------------------------------------------
create or replace function public.review_invoices(p_items jsonb) returns integer
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_item jsonb;
  v_share numeric;
  v_share_iva numeric;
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
    if v_kind = 'partial' and (v_share is null or round(v_share, 2) <= 0 or round(v_share, 2) >= 100) then
      raise exception 'invalid deductible_share' using errcode = '22023';
    end if;
    v_share_iva := (v_item ->> 'deductible_share_iva')::numeric;
    if v_share_iva is not null and (v_share_iva < 0 or v_share_iva > 100) then
      raise exception 'invalid deductible_share_iva' using errcode = '22023';
    end if;
    update public.invoices
       set deductibility = v_kind, deductible_share = v_share, deductible_share_iva = v_share_iva
     where id = (v_item ->> 'id')::uuid and owner_id = auth.uid() and direction = 'received'
       and status in ('draft', 'confirmed') and deductibility = 'pending_review'
       and not app_private.period_is_filed(owner_id, issue_date);
    get diagnostics v_rows = row_count;
    v_count := v_count + v_rows;
  end loop;
  return v_count;
end $$;
revoke all on function public.review_invoices(jsonb) from public, anon;
grant execute on function public.review_invoices(jsonb) to authenticated;
