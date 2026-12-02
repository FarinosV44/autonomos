-- =====================================================================
-- Liquidez real (saldo introducido a mano) y pagos pendientes de gastos.
--
-- 1. account_balances: saldo de la cuenta que el cliente indica a mano, con su fecha (aún sin integración bancaria).
--    Un saldo por titular y día; se conservan los 400 más recientes. El cliente solo LEE y BORRA los suyos: el alta o la
--    corrección pasa por save_account_balance (SECURITY DEFINER), que toma el titular de auth.uid(), exige el segundo
--    factor (mfa_ok) y valida el rango del importe y que la fecha no sea futura (hora de Madrid). Nada del banco se lee.
--    Políticas: RLS de titular y la restrictiva mfa_required de 20261201000300.
-- 2. edit_invoice: pagar una factura de GASTOS (estado, vencimiento y fecha de pago) ya no se bloquea por tener el trimestre
--    presentado cuando la factura no lleva retención. Antes cualquier cambio de una recibida confirmada comprobaba
--    period_is_filed, y marcar como pagada hoy una factura de un trimestre ya presentado fallaba con period_filed aunque no
--    cambiase ningún modelo: el pago de una factura sin retención no afecta al 303, al 130 ni al 111/115 (el IVA se deduce al
--    recibir la factura, art. 99 LIVA). Con retención, la fecha de pago decide el trimestre del 111 o 115 (art. 78.1 RIRPF) y
--    el bloqueo se mantiene, salvo para un gasto con retención aún pendiente y sin fecha de pago (no entró en ningún modelo
--    presentado): entonces solo se comprueba el trimestre de la nueva fecha de pago. El resto del cuerpo de la función no cambia respecto a 20261201000800.
-- =====================================================================

create table public.account_balances (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  -- Euros × 100, con signo (una cuenta puede estar en descubierto). Tope: 100 M€, el que admite el motor fiscal.
  balance_cents bigint not null check (balance_cents between -10000000000 and 10000000000),
  balance_date date not null check (balance_date >= date '2000-01-01'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, balance_date)
);
create index account_balances_latest_idx on public.account_balances (owner_id, balance_date desc);
create trigger account_balances_updated before update on public.account_balances for each row execute function public.set_updated_at();

alter table public.account_balances enable row level security;
create policy account_balances_own on public.account_balances for select to authenticated using (owner_id = auth.uid());
create policy account_balances_own_delete on public.account_balances for delete to authenticated using (owner_id = auth.uid());
create policy mfa_required on public.account_balances as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));
revoke all on public.account_balances from anon, authenticated;
grant select, delete on public.account_balances to authenticated;
grant all on public.account_balances to service_role;

create or replace function public.save_account_balance(p_balance_cents bigint, p_balance_date date) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_today date := (now() at time zone 'Europe/Madrid')::date;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not app_private.mfa_ok() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  if p_balance_cents is null or p_balance_cents < -10000000000 or p_balance_cents > 10000000000 then
    raise exception 'invalid_balance' using errcode = '22023';
  end if;
  if p_balance_date is null or p_balance_date < date '2000-01-01' or p_balance_date > v_today then
    raise exception 'invalid_balance_date' using errcode = '22023';
  end if;
  insert into public.account_balances (owner_id, balance_cents, balance_date)
  values (auth.uid(), p_balance_cents, p_balance_date)
  on conflict (owner_id, balance_date) do update set balance_cents = excluded.balance_cents;
  -- Tope de filas por titular: se conservan los 400 saldos más recientes.
  delete from public.account_balances b
   where b.owner_id = auth.uid()
     and b.id in (select id from public.account_balances where owner_id = auth.uid() order by balance_date desc offset 400);
end $$;
revoke all on function public.save_account_balance(bigint, date) from public, anon;
grant execute on function public.save_account_balance(bigint, date) to authenticated;

-- ---------------------------------------------------------------------
-- edit_invoice (ver punto 2 de la cabecera).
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

  -- Trimestre ya presentado: las cifras de una factura confirmada no cambian. Los datos de cobro de una emitida y los de pago
  -- de un gasto SIN retención sí pueden cambiar: no afectan a ningún modelo (con retención, la fecha de pago fija el 111 o 115).
  -- Un gasto CON retención aún pendiente y sin fecha de pago no entró en ningún 111/115 presentado: al pagarlo solo importa
  -- el trimestre de la NUEVA fecha de pago (o el de la factura si se marca pagado sin fecha, porque entonces se asigna a ella).
  if v_old.status = 'confirmed' and v_only_collection and v_old.direction = 'received' and v_old.withholding_cents <> 0
     and v_old.payment_status = 'pending' and v_old.payment_date is null then
    if app_private.period_is_filed(v_old.owner_id, v_new.payment_date)
       or (v_new.payment_date is null and v_new.payment_status is distinct from 'pending'
           and app_private.period_is_filed(v_old.owner_id, v_old.issue_date)) then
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
