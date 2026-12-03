-- =====================================================================
-- VERI*FACTU fase 2-B: emisión de facturas desde la aplicación (issue_invoice).
--
-- 1. Datos de la factura completa que faltaban (Real Decreto 1619/2012, art. 6.1): domicilio del emisor (profiles.fiscal_address
--    y copia en la factura, issuer_address, para que una mudanza no cambie facturas ya emitidas) y del destinatario
--    (counterparty_address) (letra e); cantidad y precio unitario sin impuesto (letra f); fecha de la operación si es distinta
--    de la de expedición (letra i; FechaOperacion del registro). vat_zero_reason guarda por qué una factura al 0 % no lleva IVA
--    (E1 exenta art. 20 LIVA, N1 no sujeta): lo necesita el registro y su reintento.
-- 2. issue_invoice: UNA transacción que comprueba titular, segundo factor, perfil, cadena VERI*FACTU verificada (verified_at),
--    trimestre no presentado, régimen (sin criterio de caja) e importes, reserva el número y crea la factura confirmada. Si algo
--    falla no se reserva nada: no quedan huecos. Idempotente por issue_request_id (token del formulario): un doble envío
--    devuelve la misma factura.
-- =====================================================================

alter table public.profiles add column fiscal_address text check (char_length(fiscal_address) <= 200);

alter table public.invoices
  add column issuer_address text check (char_length(issuer_address) <= 200),
  add column counterparty_address text check (char_length(counterparty_address) <= 200),
  add column operation_date date,
  add column quantity numeric(12, 3) check (quantity > 0),
  add column unit_price_cents bigint check (unit_price_cents > 0),
  add column vat_zero_reason text check (vat_zero_reason in ('E1', 'N1')),
  add column issue_request_id uuid;

create unique index invoices_issue_request_uidx on public.invoices (owner_id, issue_request_id) where issue_request_id is not null;

create or replace function public.issue_invoice(
  p_request_id uuid,
  p_series text,
  p_issue_date date,
  p_operation_date date,
  p_issuer_address text,
  p_counterparty_name text,
  p_counterparty_tax_id text,
  p_counterparty_address text,
  p_concept text,
  p_quantity numeric,
  p_unit_price_cents bigint,
  p_base_cents bigint,
  p_vat_rate numeric,
  p_vat_cents bigint,
  p_vat_zero_reason text,
  p_withholding_rate numeric,
  p_withholding_cents bigint,
  p_total_cents bigint,
  p_payment_status text,
  p_due_date date
) returns table (invoice_id uuid, invoice_number text, created boolean)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_series text := btrim(coalesce(p_series, ''));
  v_year integer;
  v_n bigint;
  v_number text;
  v_id uuid;
  v_today date := (now() at time zone 'Europe/Madrid')::date;
  v_tries integer := 0;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not app_private.mfa_ok() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'request_id_required' using errcode = '22023';
  end if;

  -- Un solo envío a la vez por titular (mismo bloqueo que la unicidad de números registrados).
  perform pg_advisory_xact_lock(hashtextextended('invoice_number:' || v_uid::text, 2026120301));

  -- Doble envío del mismo formulario: la misma factura, sin reservar otro número.
  select i.id, i.number into v_id, v_number from public.invoices i where i.owner_id = v_uid and i.issue_request_id = p_request_id;
  if found then
    return query select v_id, v_number, false;
    return;
  end if;

  select * into v_profile from public.profiles p where p.id = v_uid;
  if not found or nullif(btrim(v_profile.tax_id), '') is null then
    raise exception 'issuer_tax_id_missing' using errcode = '22023';
  end if;
  if nullif(btrim(v_profile.full_name), '') is null then
    raise exception 'issuer_name_missing' using errcode = '22023';
  end if;
  if v_profile.vat_regime = 'criterio_caja' then
    raise exception 'cash_basis_unsupported' using errcode = '22023';
  end if;
  if nullif(btrim(p_issuer_address), '') is null or char_length(btrim(p_issuer_address)) > 200 then
    raise exception 'issuer_address_missing' using errcode = '22023';
  end if;
  -- El NIF del perfil tiene que tener su cadena verificada con el certificado (la misma barrera que verifactu_append_record).
  if not exists (select 1 from public.verifactu_chains c where c.issuer_nif = v_profile.tax_id and c.owner_id = v_uid and c.verified_at is not null) then
    raise exception 'issuer_unverified' using errcode = '42501';
  end if;
  -- Y un certificado VIGENTE del mismo NIF (20261203000200): sin él no se podría registrar, y la factura quedaría pendiente.
  if not exists (select 1 from public.verifactu_certificates vc where vc.owner_id = v_uid and vc.nif = v_profile.tax_id and vc.not_before <= now() and vc.not_after > now()) then
    raise exception 'issuer_unverified' using errcode = '42501';
  end if;

  if p_issue_date is null or p_issue_date < date '2024-10-28' or p_issue_date > v_today then
    raise exception 'invalid_issue_date' using errcode = '22023';
  end if;
  if p_operation_date is not null and (p_operation_date > v_today or p_operation_date < p_issue_date - interval '25 years') then
    raise exception 'invalid_operation_date' using errcode = '22023';
  end if;
  if app_private.period_is_filed(v_uid, p_issue_date) then
    raise exception 'period_filed' using errcode = '42501';
  end if;
  if char_length(v_series) > 20 or position('-' in v_series) > 0 or v_series !~ '^[ -~]*$' or v_series ~ '["''<>=]' then
    raise exception 'invalid_series' using errcode = '22023';
  end if;
  if nullif(btrim(p_counterparty_name), '') is null or char_length(p_counterparty_name) > 120
     or p_counterparty_tax_id !~ '^[0-9A-Z]{9}$'
     or nullif(btrim(p_counterparty_address), '') is null or char_length(p_counterparty_address) > 200
     or nullif(btrim(p_concept), '') is null or char_length(p_concept) > 500 then
    raise exception 'invalid_invoice' using errcode = '22023';
  end if;
  if p_payment_status not in ('unknown', 'pending', 'paid') or (p_due_date is not null and (p_payment_status <> 'pending' or p_due_date < p_issue_date)) then
    raise exception 'invalid_invoice' using errcode = '22023';
  end if;

  -- Importes: los calcula el servidor (src/lib/invoice-row.ts); aquí se comprueba que cuadran (redondeo half-away, como allí).
  if p_quantity is null or p_quantity <= 0 or p_unit_price_cents is null or p_unit_price_cents <= 0
     or p_base_cents is distinct from round(p_quantity * p_unit_price_cents)::bigint or p_base_cents <= 0
     or p_vat_rate not in (0, 4, 10, 21) or p_vat_cents is distinct from round(p_base_cents * p_vat_rate / 100)::bigint
     or p_withholding_rate not in (0, 7, 15, 19) or p_withholding_cents is distinct from round(p_base_cents * p_withholding_rate / 100)::bigint
     or p_total_cents is distinct from p_base_cents + p_vat_cents - p_withholding_cents then
    raise exception 'amounts_mismatch' using errcode = '22023';
  end if;
  if (p_vat_rate = 0) is distinct from (p_vat_zero_reason is not null) or (p_vat_zero_reason is not null and p_vat_zero_reason not in ('E1', 'N1')) then
    raise exception 'zero_rate_treatment_required' using errcode = '22023';
  end if;

  -- Reserva del número en la misma transacción. Se saltan los números que ya usa otra emitida del titular (p. ej. registrada a
  -- mano): están ocupados, no son huecos.
  v_year := extract(year from p_issue_date)::integer;
  loop
    v_tries := v_tries + 1;
    if v_tries > 1000 then
      raise exception 'number_not_unique' using errcode = '23505';
    end if;
    insert into public.invoice_number_sequences as s (owner_id, series, year, last_number)
    values (v_uid, v_series, v_year, 1)
    on conflict (owner_id, series, year) do update set last_number = s.last_number + 1, updated_at = now()
    returning s.last_number into v_n;
    v_number := v_year::text || '-' || case when v_n < 10000 then lpad(v_n::text, 4, '0') else v_n::text end;
    exit when not exists (
      select 1 from public.invoices o
       where o.owner_id = v_uid and o.direction = 'issued' and o.number is not null
         and (o.status <> 'void' or o.vf_hash is not null)
         and btrim(coalesce(o.series, '')) = v_series and btrim(o.number) = v_number
         and extract(year from o.issue_date) = v_year);
  end loop;

  update public.profiles set fiscal_address = btrim(p_issuer_address) where id = v_uid and fiscal_address is distinct from btrim(p_issuer_address);

  insert into public.invoices (
    owner_id, direction, series, number, issue_date, operation_date, issuer_address, counterparty_name, counterparty_tax_id,
    counterparty_address, concept, quantity, unit_price_cents, base_cents, vat_rate, vat_cents, vat_zero_reason, withholding_rate,
    withholding_cents, total_cents, deductibility, payment_status, due_date, status, issue_request_id)
  values (
    v_uid, 'issued', nullif(v_series, ''), v_number, p_issue_date, p_operation_date, btrim(p_issuer_address), btrim(p_counterparty_name),
    p_counterparty_tax_id, btrim(p_counterparty_address), btrim(p_concept), p_quantity, p_unit_price_cents, p_base_cents, p_vat_rate,
    p_vat_cents, p_vat_zero_reason, p_withholding_rate, p_withholding_cents, p_total_cents, 'not_applicable', p_payment_status,
    p_due_date, 'confirmed', p_request_id)
  returning id into v_id;

  return query select v_id, v_number, true;
end $$;
revoke all on function public.issue_invoice(uuid, text, date, date, text, text, text, text, text, numeric, bigint, bigint, numeric, bigint, text, numeric, bigint, bigint, text, date) from public, anon;
grant execute on function public.issue_invoice(uuid, text, date, date, text, text, text, text, text, numeric, bigint, bigint, numeric, bigint, text, numeric, bigint, bigint, text, date) to authenticated;
