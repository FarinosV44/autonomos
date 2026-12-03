-- =====================================================================
-- VERI*FACTU, fase 1 (núcleo, sin remisión a la AEAT): registros de facturación encadenados, reserva de números y unicidad
-- de la numeración de facturas emitidas. Diseño y fuentes oficiales: docs/VERIFACTU.md. Lo que ya existía: docs/VERIFACTU-READY.md
-- (columnas vf_* de invoices, invoices_guard y edit_invoice, que siguen igual).
--
-- 1. verifactu_chains: cabeza de la cadena de registros de cada NIF emisor (Orden HAC/1177/2024, art. 7: una sola cadena de altas
--    y anulaciones por obligado tributario y sistema). Guarda el último eslabón (secuencia, huella, serie-número y fecha) y el
--    titular que la usa. Un NIF solo lo usa UN titular a la vez (si otro titular intenta emitir con ese NIF: issuer_taken).
--    BARRERA: la cadena debe existir con titular y verified_at (prueba de que el NIF es del titular, que hará la fase 2 con su
--    certificado electrónico). Esta migración NO crea cadenas ni marca ninguna como verificada: hasta la fase 2 todo alta y
--    toda anulación terminan en issuer_unverified. Si la cuenta se borra, owner_id queda a null y la cadena se conserva; para
--    continuarla, otro titular tendrá que verificarse de nuevo.
-- 2. verifactu_records: cada registro de alta o anulación con su huella, la huella anterior, la secuencia, la cadena exacta de
--    entrada de la huella, la fecha-hora-huso de generación (texto exacto y timestamptz), el XML y el estado de remisión
--    (pendiente hasta la fase 2). INMUTABLE: sin DELETE ni TRUNCATE para nadie; UPDATE solo del estado de remisión (service_role)
--    y, por las claves foráneas, el paso a null de owner_id e invoice_id al borrar la cuenta (los registros se conservan por ley).
-- 3. verifactu_append_record (solo service_role): añade el siguiente eslabón de forma ATÓMICA. Bloquea la cabeza de la cadena
--    (FOR UPDATE) y exige que siga donde el servidor la leyó (secuencia y huella anterior: comparar y cambiar). Si otra emisión se
--    adelantó, falla con chain_conflict (40001) y el servidor reintenta con la cabeza nueva: dos emisiones a la vez nunca comparten
--    huella anterior (además lo impiden dos índices únicos). Comprueba que el titular es el de la factura y el del NIF, que la
--    factura es emitida y confirmada, que serie-número, fecha e importes del registro son los de la factura, que la cadena de
--    entrada de la huella es la que manda la especificación de la AEAT para esos campos y que su SHA-256 es la huella. En un alta
--    rellena invoices.vf_*; en una anulación pasa la factura a 'void'. La anulación identifica la factura con NIF, serie-número
--    y fecha de SU registro de alta (no con el NIF actual del perfil) y no se admite si el trimestre ya está presentado
--    (303, 130, 111 o 115 en filed/receipt_received, como invoices_guard). El XML debe llevar el eslabón anterior de la cabeza.
-- 4. invoice_number_sequences + reserve_invoice_number (solo service_role): siguiente número por titular, serie y año con bloqueo
--    de fila (INSERT ... ON CONFLICT DO UPDATE), sin huecos por concurrencia.
-- 5. Numeración. Para las facturas REGISTRADAS (vf_hash) la serie + número + año es único y lo sigue siendo tras anularlas
--    (invoices_registered_number_uidx; una factura nueva con ese número: number_taken_by_registered, 23505). Para las demás se
--    mantiene el criterio de siempre (invoices_dedupe_idx; el motor señala los repetidos): un índice único general podría fallar
--    al aplicar la migración sobre datos ya importados con números repetidos, y cambiaría lo que el importador trata como
--    duplicado. El alta exige además que ninguna otra emitida no anulada del titular tenga ese número (number_not_unique).
-- 7. profiles.tax_id no cambia mientras el titular tenga registros encadenados (tax_id_locked).
-- 6. invoices_log_corrections deja fuera las columnas vf_*: rellenarlas no es una corrección de la factura (la traza es el propio
--    registro encadenado).
--
-- RLS: el titular LEE lo suyo (con la política restrictiva mfa_required, como el resto de tablas de cliente); ningún cliente
-- escribe. service_role lee y solo puede actualizar el estado de remisión; las escrituras van por las funciones SECURITY DEFINER.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Cabeza de cadena por NIF emisor
-- ---------------------------------------------------------------------
create table public.verifactu_chains (
  issuer_nif text primary key check (issuer_nif ~ '^[0-9A-Z]{9}$'),
  owner_id uuid references public.profiles (id) on delete set null,
  last_seq bigint not null default 0 check (last_seq >= 0),
  last_record_id uuid,
  last_hash text check (last_hash ~ '^[0-9A-F]{64}$'),
  last_num_serie text check (char_length(last_num_serie) between 1 and 60),
  last_fecha_expedicion date,
  last_generated_at timestamptz,
  -- Prueba de que el NIF es del titular (fase 2: certificado electrónico). Nula = no se registra nada en esta cadena.
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint verifactu_chains_head check ((last_seq = 0) = (last_hash is null) and (last_seq = 0) = (last_record_id is null))
);
create index verifactu_chains_owner_idx on public.verifactu_chains (owner_id);

-- ---------------------------------------------------------------------
-- 2. Registros de facturación
-- ---------------------------------------------------------------------
create table public.verifactu_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles (id) on delete set null,
  issuer_nif text not null references public.verifactu_chains (issuer_nif),
  invoice_id uuid references public.invoices (id) on delete set null,
  kind text not null check (kind in ('alta', 'anulacion')),
  chain_seq bigint not null check (chain_seq >= 1),
  prev_hash text check (prev_hash ~ '^[0-9A-F]{64}$'),
  hash text not null check (hash ~ '^[0-9A-F]{64}$'),
  hash_input text not null check (char_length(hash_input) <= 1000),
  num_serie text not null check (char_length(num_serie) between 1 and 60),
  fecha_expedicion date not null,
  tipo_factura text check (tipo_factura in ('F1', 'F2')),
  cuota_total_cents bigint,
  importe_total_cents bigint,
  generated_at timestamptz not null,
  -- Texto exacto de FechaHoraHusoGenRegistro (timestamptz pierde el huso con el que se escribió).
  generated_at_text text not null check (generated_at_text ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$'),
  xml text not null check (char_length(xml) <= 100000),
  core_version text not null check (char_length(core_version) between 1 and 20),
  remission_status text not null default 'pending' check (remission_status in ('pending', 'sent', 'accepted', 'accepted_with_errors', 'rejected')),
  remission_error text check (char_length(remission_error) <= 500),
  remission_updated_at timestamptz,
  created_at timestamptz not null default now(),
  constraint verifactu_records_first check ((chain_seq = 1) = (prev_hash is null)),
  constraint verifactu_records_alta_fields check ((kind = 'alta') = (tipo_factura is not null and cuota_total_cents is not null and importe_total_cents is not null)),
  constraint verifactu_records_seq_uq unique (issuer_nif, chain_seq)
);
-- Nadie comparte huella anterior ni hay dos primeros registros en una cadena.
create unique index verifactu_records_prev_uidx on public.verifactu_records (issuer_nif, prev_hash) where prev_hash is not null;
create unique index verifactu_records_first_uidx on public.verifactu_records (issuer_nif) where prev_hash is null;
create unique index verifactu_records_hash_uidx on public.verifactu_records (issuer_nif, hash);
-- Un alta y, como mucho, una anulación por factura.
-- Dos altas no comparten identificador de factura (NIF, serie-número y fecha de expedición).
create unique index verifactu_records_alta_id_uidx on public.verifactu_records (issuer_nif, num_serie, fecha_expedicion) where kind = 'alta';
create unique index verifactu_records_invoice_kind_uidx on public.verifactu_records (invoice_id, kind) where invoice_id is not null;
create index verifactu_records_owner_idx on public.verifactu_records (owner_id, created_at);
create index verifactu_records_pending_idx on public.verifactu_records (created_at) where remission_status = 'pending';

-- Inmutabilidad: ni DELETE ni TRUNCATE; en UPDATE solo cambian el estado de remisión y, al borrar la cuenta o la factura (claves
-- foráneas ON DELETE SET NULL), owner_id / invoice_id a null. Se aplica a todos los roles, también a service_role y al dueño.
create or replace function app_private.verifactu_records_immutable() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'verifactu_record_immutable' using errcode = '42501';
  end if;
  if (to_jsonb(new) - array['remission_status', 'remission_error', 'remission_updated_at', 'owner_id', 'invoice_id'])
     is distinct from (to_jsonb(old) - array['remission_status', 'remission_error', 'remission_updated_at', 'owner_id', 'invoice_id'])
     or (new.owner_id is distinct from old.owner_id and new.owner_id is not null)
     or (new.invoice_id is distinct from old.invoice_id and new.invoice_id is not null) then
    raise exception 'verifactu_record_immutable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function app_private.verifactu_records_immutable() from public, anon, authenticated;
create trigger verifactu_records_no_update before update on public.verifactu_records for each row execute function app_private.verifactu_records_immutable();
create trigger verifactu_records_no_delete before delete on public.verifactu_records for each row execute function app_private.verifactu_records_immutable();
create trigger verifactu_records_no_truncate before truncate on public.verifactu_records for each statement execute function app_private.verifactu_records_immutable();

-- Una cabeza de cadena no se borra (los registros la referencian) ni se vacía.
create or replace function app_private.verifactu_chains_no_delete() returns trigger
language plpgsql as $$
begin
  raise exception 'verifactu_chain_immutable' using errcode = '42501';
end $$;
revoke all on function app_private.verifactu_chains_no_delete() from public, anon, authenticated;
create trigger verifactu_chains_no_delete before delete on public.verifactu_chains for each row execute function app_private.verifactu_chains_no_delete();
create trigger verifactu_chains_no_truncate before truncate on public.verifactu_chains for each statement execute function app_private.verifactu_chains_no_delete();

-- ---------------------------------------------------------------------
-- 4. Reserva de números por serie y año
-- ---------------------------------------------------------------------
create table public.invoice_number_sequences (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  series text not null default '' check (char_length(series) <= 20),
  year integer not null check (year between 2000 and 2100),
  last_number bigint not null check (last_number between 1 and 999999999),
  updated_at timestamptz not null default now(),
  primary key (owner_id, series, year)
);

-- ---------------------------------------------------------------------
-- RLS y permisos
-- ---------------------------------------------------------------------
alter table public.verifactu_chains enable row level security;
alter table public.verifactu_records enable row level security;
alter table public.invoice_number_sequences enable row level security;

create policy verifactu_chains_select on public.verifactu_chains for select to authenticated using (owner_id = auth.uid());
create policy verifactu_records_select on public.verifactu_records for select to authenticated using (owner_id = auth.uid());
create policy invoice_number_sequences_select on public.invoice_number_sequences for select to authenticated using (owner_id = auth.uid());
create policy mfa_required on public.verifactu_chains as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));
create policy mfa_required on public.verifactu_records as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));
create policy mfa_required on public.invoice_number_sequences as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));

revoke all on public.verifactu_chains, public.verifactu_records, public.invoice_number_sequences from public, anon, authenticated, service_role;
grant select on public.verifactu_chains, public.verifactu_records, public.invoice_number_sequences to authenticated, service_role;
-- service_role solo anota el resultado de la remisión (fase 2).
grant update (remission_status, remission_error, remission_updated_at) on public.verifactu_records to service_role;

-- ---------------------------------------------------------------------
-- 3. Alta atómica del siguiente eslabón
-- ---------------------------------------------------------------------
-- Importe en céntimos → formato del XML y de la huella (dos decimales, punto; igual que centsToAmount en src/lib/verifactu/format.ts).
create or replace function app_private.vf_amount(p_cents bigint) returns text
language sql immutable as $$
  select case when p_cents < 0 then '-' else '' end || (abs(p_cents) / 100)::text || '.' || lpad((abs(p_cents) % 100)::text, 2, '0')
$$;
revoke all on function app_private.vf_amount(bigint) from public, anon, authenticated;

create or replace function public.verifactu_append_record(
  p_owner uuid,
  p_invoice_id uuid,
  p_kind text,
  p_issuer_nif text,
  p_expected_seq bigint,
  p_prev_hash text,
  p_hash text,
  p_hash_input text,
  p_num_serie text,
  p_fecha_expedicion date,
  p_tipo_factura text,
  p_cuota_total_cents bigint,
  p_importe_total_cents bigint,
  p_generated_at_text text,
  p_xml text,
  p_core_version text
) returns table (record_id uuid, chain_seq bigint)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_inv public.invoices;
  v_head public.verifactu_chains;
  v_alta public.verifactu_records;
  v_nif text;
  v_generated timestamptz;
  v_fecha text;
  v_expected text;
  v_id uuid;
  v_seq bigint;
begin
  perform app_private.require_service_role();
  if p_kind is null or p_kind not in ('alta', 'anulacion') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_hash is null or p_hash !~ '^[0-9A-F]{64}$' or (p_prev_hash is not null and p_prev_hash !~ '^[0-9A-F]{64}$') then
    raise exception 'invalid_hash' using errcode = '22023';
  end if;
  if p_expected_seq is null or p_expected_seq < 0 or (p_expected_seq = 0) <> (p_prev_hash is null) then
    raise exception 'invalid_chain_position' using errcode = '22023';
  end if;
  if p_generated_at_text is null or p_generated_at_text !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$' then
    raise exception 'invalid_generated_at' using errcode = '22023';
  end if;
  v_generated := p_generated_at_text::timestamptz;
  -- La fecha-hora de generación es la del momento (Orden HAC/1177/2024, art. 7: error máximo de un minuto). Aquí se tolera el
  -- desfase entre los relojes del servidor y de la base de datos.
  if abs(extract(epoch from (clock_timestamp() - v_generated))) > 300 then
    raise exception 'clock_skew' using errcode = '22023';
  end if;

  -- La factura es del titular, emitida y confirmada, y el registro dice lo mismo que ella.
  select * into v_inv from public.invoices i where i.id = p_invoice_id for update;
  if not found or v_inv.owner_id is distinct from p_owner then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;
  if v_inv.direction <> 'issued' or v_inv.status <> 'confirmed' then
    raise exception 'invoice_not_issued_confirmed' using errcode = '55000';
  end if;
  -- La serie no lleva «-»: es el separador de NumSerieFactura (serie-número) y la unión sería ambigua.
  if position('-' in btrim(coalesce(v_inv.series, ''))) > 0 then
    raise exception 'invalid_series' using errcode = '22023';
  end if;
  if concat_ws('-', nullif(btrim(v_inv.series), ''), nullif(btrim(v_inv.number), '')) is distinct from p_num_serie
     or v_inv.issue_date is distinct from p_fecha_expedicion then
    raise exception 'record_mismatch' using errcode = '22023';
  end if;
  if p_kind = 'alta' then
    -- El NIF emisor del alta es el del perfil del titular.
    select p.tax_id into v_nif from public.profiles p where p.id = p_owner;
    if v_nif is null or v_nif is distinct from p_issuer_nif then
      raise exception 'issuer_mismatch' using errcode = '42501';
    end if;
    if v_inv.vf_hash is not null or exists (select 1 from public.verifactu_records r where r.invoice_id = p_invoice_id and r.kind = 'alta') then
      raise exception 'already_registered' using errcode = '23505';
    end if;
    if p_tipo_factura is null or p_tipo_factura not in ('F1', 'F2')
       or p_cuota_total_cents is distinct from v_inv.vat_cents
       or p_importe_total_cents is distinct from (v_inv.base_cents + v_inv.vat_cents) then
      raise exception 'record_mismatch' using errcode = '22023';
    end if;
    -- Número único: ninguna otra emitida del titular, no anulada o ya registrada, con la misma serie, número y año. El bloqueo
    -- asesor por titular es el mismo que toma app_private.invoices_registered_number_guard.
    perform pg_advisory_xact_lock(hashtextextended('invoice_number:' || p_owner::text, 2026120301));
    if exists (
      select 1 from public.invoices o
       where o.owner_id = p_owner and o.id <> p_invoice_id and o.direction = 'issued' and o.number is not null
         and (o.status <> 'void' or o.vf_hash is not null)
         and btrim(coalesce(o.series, '')) = btrim(coalesce(v_inv.series, '')) and btrim(o.number) = btrim(v_inv.number)
         and extract(year from o.issue_date) = extract(year from v_inv.issue_date)) then
      raise exception 'number_not_unique' using errcode = '23505';
    end if;
  else
    if v_inv.vf_hash is null then
      raise exception 'not_registered' using errcode = '55000';
    end if;
    -- La anulación identifica la factura con los datos de SU alta (no con el NIF actual del perfil) y va a esa cadena.
    select * into v_alta from public.verifactu_records r where r.invoice_id = p_invoice_id and r.kind = 'alta';
    if not found then
      raise exception 'not_registered' using errcode = '55000';
    end if;
    if p_issuer_nif is distinct from v_alta.issuer_nif or p_num_serie is distinct from v_alta.num_serie
       or p_fecha_expedicion is distinct from v_alta.fecha_expedicion then
      raise exception 'record_mismatch' using errcode = '22023';
    end if;
    if exists (select 1 from public.verifactu_records r where r.invoice_id = p_invoice_id and r.kind = 'anulacion') then
      raise exception 'already_voided' using errcode = '23505';
    end if;
    if p_tipo_factura is not null or p_cuota_total_cents is not null or p_importe_total_cents is not null then
      raise exception 'record_mismatch' using errcode = '22023';
    end if;
    -- Trimestre ya presentado (misma regla que invoices_guard; period_is_filed exige auth.uid(), aquí se consulta directamente).
    if exists (
      select 1 from public.tax_filings f
       where f.owner_id = p_owner and f.model in ('303', '130', '111', '115')
         and f.fiscal_year = extract(year from v_inv.issue_date)::int
         and f.period = extract(quarter from v_inv.issue_date)::int::text || 'T'
         and f.status in ('filed', 'receipt_received')) then
      raise exception 'period_filed' using errcode = '42501';
    end if;
  end if;

  -- Huella: la cadena de entrada es la de la especificación de la AEAT para estos campos y su SHA-256 (UTF-8, hex mayúsculas)
  -- es la huella. Comprobación independiente de la del servidor (src/lib/verifactu/hash.ts).
  v_fecha := to_char(p_fecha_expedicion, 'DD-MM-YYYY');
  if p_kind = 'alta' then
    v_expected := 'IDEmisorFactura=' || p_issuer_nif || '&NumSerieFactura=' || p_num_serie || '&FechaExpedicionFactura=' || v_fecha
      || '&TipoFactura=' || p_tipo_factura || '&CuotaTotal=' || app_private.vf_amount(p_cuota_total_cents)
      || '&ImporteTotal=' || app_private.vf_amount(p_importe_total_cents)
      || '&Huella=' || coalesce(p_prev_hash, '') || '&FechaHoraHusoGenRegistro=' || p_generated_at_text;
  else
    v_expected := 'IDEmisorFacturaAnulada=' || p_issuer_nif || '&NumSerieFacturaAnulada=' || p_num_serie
      || '&FechaExpedicionFacturaAnulada=' || v_fecha
      || '&Huella=' || coalesce(p_prev_hash, '') || '&FechaHoraHusoGenRegistro=' || p_generated_at_text;
  end if;
  if p_hash_input is distinct from v_expected then
    raise exception 'hash_input_mismatch' using errcode = '22023';
  end if;
  if upper(encode(sha256(convert_to(p_hash_input, 'UTF8')), 'hex')) <> p_hash then
    raise exception 'hash_mismatch' using errcode = '22023';
  end if;

  -- Cabeza de la cadena: debe existir, ser de este titular y estar verificada (fase 2, certificado). Se bloquea.
  select * into v_head from public.verifactu_chains c where c.issuer_nif = p_issuer_nif for update;
  if not found then
    raise exception 'issuer_unverified' using errcode = '42501';
  end if;
  if v_head.owner_id is not null and v_head.owner_id <> p_owner then
    raise exception 'issuer_taken' using errcode = '42501';
  end if;
  if v_head.owner_id is null or v_head.verified_at is null then
    raise exception 'issuer_unverified' using errcode = '42501';
  end if;
  -- Comparar y cambiar: el servidor construyó el registro sobre esta cabeza; si otra emisión se adelantó, a reintentar.
  if v_head.last_seq <> p_expected_seq or v_head.last_hash is distinct from p_prev_hash then
    raise exception 'chain_conflict' using errcode = '40001';
  end if;
  if v_head.last_generated_at is not null and v_generated < v_head.last_generated_at then
    raise exception 'generated_before_previous' using errcode = '22023';
  end if;

  -- El XML dice lo mismo: su huella, su hora y el eslabón anterior que es la cabeza (o PrimerRegistro). De los caracteres que se
  -- escapan, la serie solo puede llevar «&» (NumSerieFactura no admite comillas, «<», «>» ni «=»).
  if p_xml is null
     or position(('<sf:Huella>' || p_hash || '</sf:Huella></sf:Registro') in p_xml) = 0
     or position(('<sf:FechaHoraHusoGenRegistro>' || p_generated_at_text || '</sf:FechaHoraHusoGenRegistro>') in p_xml) = 0
     or position((case when v_head.last_seq = 0
           then '<sf:Encadenamiento><sf:PrimerRegistro>S</sf:PrimerRegistro></sf:Encadenamiento>'
           else '<sf:Encadenamiento><sf:RegistroAnterior><sf:IDEmisorFactura>' || v_head.issuer_nif || '</sf:IDEmisorFactura><sf:NumSerieFactura>'
             || replace(v_head.last_num_serie, '&', '&amp;') || '</sf:NumSerieFactura><sf:FechaExpedicionFactura>'
             || to_char(v_head.last_fecha_expedicion, 'DD-MM-YYYY') || '</sf:FechaExpedicionFactura><sf:Huella>' || v_head.last_hash
             || '</sf:Huella></sf:RegistroAnterior></sf:Encadenamiento>' end) in p_xml) = 0 then
    raise exception 'xml_mismatch' using errcode = '22023';
  end if;

  v_seq := v_head.last_seq + 1;
  insert into public.verifactu_records (owner_id, issuer_nif, invoice_id, kind, chain_seq, prev_hash, hash, hash_input, num_serie,
    fecha_expedicion, tipo_factura, cuota_total_cents, importe_total_cents, generated_at, generated_at_text, xml, core_version)
  values (p_owner, p_issuer_nif, p_invoice_id, p_kind, v_seq, p_prev_hash, p_hash, p_hash_input, p_num_serie,
    p_fecha_expedicion, p_tipo_factura, p_cuota_total_cents, p_importe_total_cents, v_generated, p_generated_at_text, p_xml, p_core_version)
  returning id into v_id;

  update public.verifactu_chains
     set last_seq = v_seq, last_hash = p_hash, last_record_id = v_id, last_num_serie = p_num_serie,
         last_fecha_expedicion = p_fecha_expedicion, last_generated_at = v_generated, updated_at = now()
   where issuer_nif = p_issuer_nif;

  if p_kind = 'alta' then
    update public.invoices set vf_hash = p_hash, vf_prev_hash = p_prev_hash, vf_chain_seq = v_seq, vf_generated_at = v_generated
     where id = p_invoice_id;
  else
    update public.invoices set status = 'void' where id = p_invoice_id;
  end if;

  return query select v_id, v_seq;
end $$;
revoke all on function public.verifactu_append_record(uuid, uuid, text, text, bigint, text, text, text, text, date, text, bigint, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.verifactu_append_record(uuid, uuid, text, text, bigint, text, text, text, text, date, text, bigint, bigint, text, text, text) to service_role;

-- ---------------------------------------------------------------------
-- 4 (cont.). Reserva atómica del siguiente número
-- ---------------------------------------------------------------------
create or replace function public.reserve_invoice_number(p_owner uuid, p_series text, p_year integer) returns bigint
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_series text := btrim(coalesce(p_series, ''));
  v_number bigint;
begin
  perform app_private.require_service_role();
  if p_owner is null or not exists (select 1 from public.profiles p where p.id = p_owner) then
    raise exception 'owner_not_found' using errcode = 'P0002';
  end if;
  if char_length(v_series) > 20 then
    raise exception 'invalid_series' using errcode = '22023';
  end if;
  if p_year is null or p_year < 2000 or p_year > 2100 then
    raise exception 'invalid_year' using errcode = '22023';
  end if;
  -- ON CONFLICT DO UPDATE bloquea la fila: dos reservas a la vez se serializan y nunca reciben el mismo número.
  insert into public.invoice_number_sequences as s (owner_id, series, year, last_number)
  values (p_owner, v_series, p_year, 1)
  on conflict (owner_id, series, year) do update set last_number = s.last_number + 1, updated_at = now()
  returning s.last_number into v_number;
  return v_number;
end $$;
revoke all on function public.reserve_invoice_number(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_invoice_number(uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------
-- 5. Numeración de las facturas registradas
-- ---------------------------------------------------------------------
-- No se crea un índice único general de serie + número + año: con datos ya importados que repitan número (el importador y el
-- alta manual solo impiden repetir número + fecha + contraparte, invoices_dedupe_idx) la migración fallaría al aplicarse, y
-- cambiaría lo que se trata como duplicado. La unicidad se exige donde VERI*FACTU la necesita:
--  - verifactu_append_record no da de alta una factura si otra emitida del titular (no anulada, o ya registrada) tiene la
--    misma serie, número y año (number_not_unique);
--  - una vez registrada, el número queda ocupado aunque se anule: índice único sobre las registradas (vf_hash) y un trigger
--    que impide crear o mover otra emitida a ese número (number_taken_by_registered, 23505, que el importador cuenta como
--    duplicado). Las dos comprobaciones toman el mismo bloqueo asesor por titular, así no se cruzan.
create unique index invoices_registered_number_uidx on public.invoices
  (owner_id, btrim(coalesce(series, '')), btrim(number), (extract(year from issue_date)))
  where direction = 'issued' and vf_hash is not null and number is not null;

create or replace function app_private.invoices_registered_number_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.direction <> 'issued' or new.number is null or new.owner_id is null then
    return new;
  end if;
  -- Un UPDATE que no toca la numeración (p. ej. rellenar vf_* o anular) no tiene nada que comprobar.
  if tg_op = 'UPDATE' and new.series is not distinct from old.series and new.number is not distinct from old.number
     and new.issue_date is not distinct from old.issue_date and new.direction is not distinct from old.direction
     and new.owner_id is not distinct from old.owner_id then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_number:' || new.owner_id::text, 2026120301));
  if exists (
    select 1 from public.invoices o
     where o.owner_id = new.owner_id and o.id <> new.id and o.direction = 'issued' and o.vf_hash is not null and o.number is not null
       and btrim(coalesce(o.series, '')) = btrim(coalesce(new.series, '')) and btrim(o.number) = btrim(new.number)
       and extract(year from o.issue_date) = extract(year from new.issue_date)) then
    raise exception 'number_taken_by_registered' using errcode = '23505',
      detail = 'Ese número de esa serie y año ya está en una factura registrada en VERI*FACTU (aunque esté anulada).';
  end if;
  return new;
end $$;
revoke all on function app_private.invoices_registered_number_guard() from public, anon, authenticated;
create trigger invoices_registered_number_guard
  before insert or update of series, number, issue_date, direction, owner_id on public.invoices
  for each row execute function app_private.invoices_registered_number_guard();

-- ---------------------------------------------------------------------
-- 7. El NIF del perfil no cambia con registros encadenados
-- ---------------------------------------------------------------------
-- Los registros de alta y anulación de una factura van a la cadena de SU NIF. Si el titular pudiera cambiar profiles.tax_id
-- con registros ya encadenados, sus altas nuevas irían a otra cadena y el libro mezclaría emisores. Se bloquea para todos
-- (también service_role y el dueño de las tablas): un cambio real de NIF es una baja y un alta nuevos, a tratar en fase 2.
create or replace function app_private.profiles_tax_id_lock() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.tax_id is distinct from old.tax_id
     and exists (select 1 from public.verifactu_chains c where c.owner_id = old.id and c.last_seq > 0) then
    raise exception 'tax_id_locked' using errcode = '42501',
      detail = 'El NIF tiene registros VERI*FACTU encadenados y no se puede cambiar.';
  end if;
  return new;
end $$;
revoke all on function app_private.profiles_tax_id_lock() from public, anon, authenticated;
create trigger profiles_tax_id_lock
  before update of tax_id on public.profiles
  for each row execute function app_private.profiles_tax_id_lock();

-- ---------------------------------------------------------------------
-- 6. La traza de correcciones no cuenta el encadenamiento (vf_*)
-- ---------------------------------------------------------------------
create or replace function app_private.invoices_log_corrections() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_source text;
begin
  v_source := case
    when v_uid is not null and v_uid = new.owner_id then 'user'
    when v_uid is not null and exists (select 1 from public.staff s where s.user_id = v_uid) then 'professional'
    else 'extraction' -- procesos del servidor sin usuario (service_role, OCR/IA)
  end;
  insert into public.invoice_corrections (invoice_id, field, old_value, new_value, source, changed_by)
  select new.id, n.key, o.value, n.value, v_source, v_uid
    from jsonb_each(to_jsonb(new)) n
    join jsonb_each(to_jsonb(old)) o using (key)
   where n.key not in ('id', 'created_at', 'updated_at', 'field_confidence', 'vf_hash', 'vf_prev_hash', 'vf_chain_seq', 'vf_generated_at')
     and n.value is distinct from o.value;
  return null;
end $$;
