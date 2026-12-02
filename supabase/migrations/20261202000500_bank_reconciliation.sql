-- =====================================================================
-- Conciliación bancaria: extractos (Norma 43 o CSV), movimientos y su emparejamiento con facturas pendientes.
--
-- 1. bank_statements: un extracto subido (un archivo Norma 43 con varias cuentas crea un extracto por cuenta). Solo se guarda
--    una etiqueta de la cuenta («···· 1234»), nunca el número completo.
-- 2. bank_movements: cada movimiento del extracto. Importe en céntimos con signo de la cuenta (abono +, cargo −), fecha de
--    operación y fecha valor. `movement_hash` (SHA-256 que calcula el servidor) impide guardar dos veces el mismo movimiento
--    al subir extractos que se solapan: único por titular. `status`: 'pending' (sin casar) o 'matched' (casado con una factura;
--    guarda el estado de cobro anterior de la factura para poder deshacer).
-- 3. El cliente solo LEE sus extractos y movimientos y puede BORRAR un extracto si ninguno de sus movimientos está casado
--    (si lo estuviese, el cobro o pago quedaría sin forma de deshacerse). No hay INSERT ni UPDATE para el cliente: todo pasa por
--    tres funciones SECURITY DEFINER que toman el titular de auth.uid(), exigen el segundo factor (mfa_ok) y validan cada dato:
--      · import_bank_statement: alta atómica del extracto y sus movimientos (con tope por llamada y por titular) y deduplicación.
--      · confirm_bank_matches: casa movimientos con facturas. Comprueba que el movimiento sea del titular y esté sin casar, que
--        la factura sea suya, confirmada y pendiente, y que el importe sea EXACTAMENTE lo que falta (total de la factura, ya neto
--        de retención; positivo si es emitida, negativo si es recibida). Marca la factura como cobrada o pagada con
--        payment_date = fecha valor del movimiento A TRAVÉS DE edit_invoice, así que se aplican sus bloqueos (trimestre
--        presentado, retención: la fecha de pago fija el 111/115, factura anulada…). Cada elemento va en su propia subtransacción:
--        uno que falla no tumba al resto y devuelve su motivo.
--      · undo_bank_match: restaura el estado de cobro anterior (también con edit_invoice) y deja el movimiento sin casar. Si la
--        factura ya no está pagada con esa fecha (la persona la cambió a mano), solo separa el movimiento y no toca la factura.
--    Una factura solo puede casarse con un movimiento (índice único parcial); un movimiento, con una factura (status).
-- 4. Políticas: RLS de titular y la restrictiva mfa_required de 20261201000300, como en el resto de tablas de cliente.
-- 5. edit_invoice se redefine al final (sustituye a la de 20261201001600): un gasto con retención al que solo se cambian datos de
--    pago se bloquea únicamente si el trimestre de la fecha de pago anterior o de la nueva está presentado. Hace posible deshacer.
-- =====================================================================

create table public.bank_statements (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  source text not null check (source in ('norma43', 'csv')),
  file_name text check (file_name is null or char_length(file_name) <= 120),
  account_label text check (account_label is null or char_length(account_label) <= 40),
  period_from date,
  period_to date,
  movements_count integer not null check (movements_count >= 0),
  created_at timestamptz not null default now(),
  check (period_from is null or period_to is null or period_from <= period_to)
);
create index bank_statements_owner_idx on public.bank_statements (owner_id, created_at desc);

create table public.bank_movements (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  statement_id uuid not null references public.bank_statements (id) on delete cascade,
  booking_date date not null check (booking_date >= date '2000-01-01'),
  value_date date not null check (value_date >= date '2000-01-01'),
  -- Céntimos con signo de la cuenta del cliente: abono (entra) positivo, cargo (sale) negativo. Tope: 100 M€.
  amount_cents bigint not null check (amount_cents <> 0 and amount_cents between -10000000000 and 10000000000),
  concept text not null default '' check (char_length(concept) <= 600),
  reference text not null default '' check (char_length(reference) <= 120),
  movement_hash text not null check (movement_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending' check (status in ('pending', 'matched')),
  -- Si la factura se borra más tarde, el vínculo se pierde pero el movimiento sigue marcado como casado.
  matched_invoice_id uuid references public.invoices (id) on delete set null,
  matched_at timestamptz,
  matched_score smallint check (matched_score between 0 and 100),
  prev_payment_status text check (prev_payment_status in ('unknown', 'pending', 'paid')),
  prev_payment_date date,
  created_at timestamptz not null default now(),
  unique (owner_id, movement_hash),
  check (
    (status = 'pending' and matched_invoice_id is null and matched_at is null and matched_score is null and prev_payment_status is null and prev_payment_date is null)
    or (status = 'matched' and matched_at is not null)
  )
);
create index bank_movements_pending_idx on public.bank_movements (owner_id, value_date, id) where status = 'pending';
create index bank_movements_matched_idx on public.bank_movements (owner_id, matched_at desc) where status = 'matched';
create index bank_movements_statement_idx on public.bank_movements (statement_id);
-- Una factura se casa con un solo movimiento.
create unique index bank_movements_invoice_uidx on public.bank_movements (matched_invoice_id) where matched_invoice_id is not null;

alter table public.bank_statements enable row level security;
alter table public.bank_movements enable row level security;
create policy bank_statements_own on public.bank_statements for select to authenticated using (owner_id = auth.uid());
-- Borrar un extracto solo si no tiene movimientos casados (primero hay que deshacerlos).
create policy bank_statements_own_delete on public.bank_statements for delete to authenticated
  using (owner_id = auth.uid() and not exists (select 1 from public.bank_movements m where m.statement_id = bank_statements.id and m.status = 'matched'));
create policy bank_movements_own on public.bank_movements for select to authenticated using (owner_id = auth.uid());
create policy mfa_required on public.bank_statements as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));
create policy mfa_required on public.bank_movements as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));

revoke all on public.bank_statements, public.bank_movements from anon, authenticated;
grant select (id, owner_id, source, file_name, account_label, period_from, period_to, movements_count, created_at) on public.bank_statements to authenticated;
grant delete on public.bank_statements to authenticated;
grant select (id, owner_id, statement_id, booking_date, value_date, amount_cents, concept, reference, movement_hash, status, matched_invoice_id,
  matched_at, matched_score, prev_payment_status, prev_payment_date, created_at) on public.bank_movements to authenticated;
grant all on public.bank_statements, public.bank_movements to service_role;

-- ---------------------------------------------------------------------
-- Alta atómica de un extracto con sus movimientos.
-- p_movements: [{booking_date, value_date, amount_cents, concept, reference, hash}] (hasta 3.000 por llamada).
-- Devuelve {statement_id, inserted, duplicates}; sin movimientos nuevos no deja ningún extracto.
-- ---------------------------------------------------------------------
create or replace function public.import_bank_statement(
  p_source text, p_file_name text, p_account_label text, p_period_from date, p_period_to date, p_movements jsonb
) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_n integer;
  v_statement uuid;
  v_inserted integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not app_private.mfa_ok() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  if p_source is null or p_source not in ('norma43', 'csv') then
    raise exception 'invalid_source' using errcode = '22023';
  end if;
  if p_movements is null or jsonb_typeof(p_movements) <> 'array' then
    raise exception 'invalid_movements' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_movements);
  if v_n = 0 or v_n > 3000 then
    raise exception 'invalid_movements' using errcode = '22023';
  end if;
  -- Importaciones del mismo titular de una en una: topes y deduplicación coherentes.
  perform pg_advisory_xact_lock(hashtextextended('bank_import:' || v_uid::text, 0));
  if (select count(*) from public.bank_movements where owner_id = v_uid) + v_n > 50000 then
    raise exception 'too_many_movements' using errcode = '54000';
  end if;
  if (select count(*) from public.bank_statements where owner_id = v_uid) >= 500 then
    raise exception 'too_many_statements' using errcode = '54000';
  end if;

  insert into public.bank_statements (owner_id, source, file_name, account_label, period_from, period_to, movements_count)
  values (v_uid, p_source, left(p_file_name, 120), left(p_account_label, 40), p_period_from, p_period_to, v_n)
  returning id into v_statement;

  with src as (
    select * from jsonb_to_recordset(p_movements) as x(booking_date date, value_date date, amount_cents bigint, concept text, reference text, hash text)
  ), ins as (
    insert into public.bank_movements (owner_id, statement_id, booking_date, value_date, amount_cents, concept, reference, movement_hash)
    select v_uid, v_statement, s.booking_date, s.value_date, s.amount_cents, left(coalesce(s.concept, ''), 600), left(coalesce(s.reference, ''), 120), s.hash
      from src s
    on conflict (owner_id, movement_hash) do nothing
    returning 1
  )
  select count(*)::integer into v_inserted from ins;

  if v_inserted = 0 then
    delete from public.bank_statements where id = v_statement;
    v_statement := null;
  else
    update public.bank_statements set movements_count = v_inserted where id = v_statement;
  end if;
  return jsonb_build_object('statement_id', v_statement, 'inserted', v_inserted, 'duplicates', v_n - v_inserted);
end $$;
revoke all on function public.import_bank_statement(text, text, text, date, date, jsonb) from public, anon;
grant execute on function public.import_bank_statement(text, text, text, date, date, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Confirmar emparejamientos. p_items: [{movement_id, invoice_id, score}] (hasta 200).
-- Devuelve [{movement_id, ok, error}] con un motivo por cada elemento que falle:
--   movement_not_found, movement_already_matched, invoice_not_found, invoice_not_pending, amount_mismatch,
--   invoice_already_matched, period_filed, mfa_required, invoice_not_editable, error.
-- ---------------------------------------------------------------------
create or replace function public.confirm_bank_matches(p_items jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_mid uuid;
  v_iid uuid;
  v_score integer;
  v_mov public.bank_movements;
  v_inv public.invoices;
  v_expected bigint;
  v_results jsonb := '[]'::jsonb;
  v_err text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not app_private.mfa_ok() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 200 then
    raise exception 'invalid_items' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('bank_match:' || v_uid::text, 0));

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_mid := null;
    begin
      v_mid := (v_item ->> 'movement_id')::uuid;
      v_iid := (v_item ->> 'invoice_id')::uuid;
      v_score := least(100, greatest(0, coalesce((v_item ->> 'score')::integer, 0)));

      select * into v_mov from public.bank_movements where id = v_mid and owner_id = v_uid for update;
      if not found then
        raise exception 'movement_not_found';
      end if;
      if v_mov.status <> 'pending' then
        raise exception 'movement_already_matched';
      end if;
      select * into v_inv from public.invoices where id = v_iid and owner_id = v_uid for update;
      if not found then
        raise exception 'invoice_not_found';
      end if;
      if v_inv.status <> 'confirmed' or v_inv.payment_status <> 'pending' then
        raise exception 'invoice_not_pending';
      end if;
      v_expected := case when v_inv.direction = 'issued' then v_inv.total_cents else -v_inv.total_cents end;
      if v_mov.amount_cents <> v_expected then
        raise exception 'amount_mismatch';
      end if;

      -- La fecha valor del movimiento es la fecha de cobro o de pago. edit_invoice aplica sus bloqueos (trimestre presentado,
      -- retención, factura anulada) y deja la corrección registrada.
      perform public.edit_invoice(v_iid, jsonb_build_object('payment_status', 'paid', 'payment_date', v_mov.value_date));

      update public.bank_movements
         set status = 'matched', matched_invoice_id = v_iid, matched_at = now(), matched_score = v_score,
             prev_payment_status = v_inv.payment_status, prev_payment_date = v_inv.payment_date
       where id = v_mid;
      v_results := v_results || jsonb_build_object('movement_id', v_mid, 'ok', true);
    exception when others then
      v_err := case
        when sqlstate = '23505' then 'invoice_already_matched'
        when sqlerrm in ('movement_not_found', 'movement_already_matched', 'invoice_not_found', 'invoice_not_pending', 'amount_mismatch', 'period_filed', 'mfa_required', 'invoice_not_editable') then sqlerrm
        else 'error'
      end;
      v_results := v_results || jsonb_build_object('movement_id', v_mid, 'ok', false, 'error', v_err);
    end;
  end loop;
  return v_results;
end $$;
revoke all on function public.confirm_bank_matches(jsonb) from public, anon;
grant execute on function public.confirm_bank_matches(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Deshacer un emparejamiento. Devuelve {restored}: true si se restauró el estado de cobro de la factura.
-- ---------------------------------------------------------------------
create or replace function public.undo_bank_match(p_movement_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_mov public.bank_movements;
  v_inv public.invoices;
  v_restored boolean := false;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not app_private.mfa_ok() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('bank_match:' || v_uid::text, 0));
  select * into v_mov from public.bank_movements where id = p_movement_id and owner_id = v_uid for update;
  if not found then
    raise exception 'movement_not_found' using errcode = 'P0002';
  end if;
  if v_mov.status <> 'matched' then
    raise exception 'movement_not_matched' using errcode = '55000';
  end if;
  if v_mov.matched_invoice_id is not null then
    select * into v_inv from public.invoices where id = v_mov.matched_invoice_id and owner_id = v_uid for update;
    -- Solo se revierte lo que hizo la conciliación: factura aún pagada con la fecha valor del movimiento.
    if found and v_inv.status in ('draft', 'confirmed') and v_inv.payment_status = 'paid' and v_inv.payment_date is not distinct from v_mov.value_date then
      perform public.edit_invoice(v_inv.id, jsonb_build_object('payment_status', coalesce(v_mov.prev_payment_status, 'pending'), 'payment_date', v_mov.prev_payment_date));
      v_restored := true;
    end if;
  end if;
  update public.bank_movements
     set status = 'pending', matched_invoice_id = null, matched_at = null, matched_score = null, prev_payment_status = null, prev_payment_date = null
   where id = p_movement_id;
  return jsonb_build_object('restored', v_restored);
end $$;
revoke all on function public.undo_bank_match(uuid) from public, anon;
grant execute on function public.undo_bank_match(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- edit_invoice: nueva versión (sustituye a la de 20261201001600) para que DESHACER una conciliación no se bloquee sin motivo.
-- Cuando solo cambian datos de pago (estado, vencimiento, fecha de pago) de una factura RECIBIDA CON RETENCIÓN, lo único que
-- decide si hay que bloquear es el trimestre en el que cae el pago antes y después (art. 78.1 RIRPF: la fecha de pago fija el
-- trimestre del 111 o 115). Fecha de pago efectiva = payment_date, o la de emisión si está pagada sin fecha (se asigna a ella);
-- sin pagar, no hay fecha. Si el trimestre de alguna de las dos está presentado, period_filed; si no, se deja pasar. Antes,
-- devolver a «pendiente» un gasto del 1T (presentado) pagado en el 2T (abierto) fallaba por la fecha de emisión aunque el
-- cambio no tocase ningún modelo presentado. Cambia SOLO ese bloque; el resto del cuerpo es idéntico al de 20261201001600.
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
  v_pay_old date;
  v_pay_new date;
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

  -- Trimestre ya presentado: las cifras de una factura confirmada no cambian. Los datos de cobro de una emitida y los de pago
  -- de un gasto SIN retención sí pueden cambiar: no afectan a ningún modelo. Con retención y solo datos de pago, cuentan
  -- únicamente los trimestres de la fecha de pago anterior y de la nueva (ver la cabecera de esta función).
  if v_old.status = 'confirmed' and v_only_collection and v_old.direction = 'received' and v_old.withholding_cents <> 0 then
    v_pay_old := case when v_old.payment_status = 'pending' then v_old.payment_date else coalesce(v_old.payment_date, v_old.issue_date) end;
    v_pay_new := case when v_new.payment_status = 'pending' then v_new.payment_date else coalesce(v_new.payment_date, v_new.issue_date) end;
    if app_private.period_is_filed(v_old.owner_id, v_pay_old) or app_private.period_is_filed(v_old.owner_id, v_pay_new) then
      raise exception 'period_filed' using errcode = '42501';
    end if;
  elsif v_old.status = 'confirmed' and not (v_only_collection and (v_old.direction = 'issued' or v_old.withholding_cents = 0)) then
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
