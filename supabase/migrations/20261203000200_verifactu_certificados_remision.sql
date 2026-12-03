-- =====================================================================
-- VERI*FACTU, fase 2-A: certificado electrónico de cada titular y remisión a la AEAT. Diseño y fuentes: docs/VERIFACTU.md.
-- Se apoya en 20261203000100 (verifactu_chains, verifactu_records, verifactu_append_record), que no cambia salvo la función de
-- inmutabilidad de los registros (que ahora deja anotar también las columnas nuevas de remisión), el estado nuevo
-- 'accepted_unconfirmed' y un disparador que exige un certificado vigente para encadenar (punto 5).
--
-- 1. verifactu_certificates: UN certificado por titular. Metadatos legibles por el titular (NIF, titular del certificado,
--    emisor, huella SHA-256, vigencia) y, aparte, la clave privada y el certificado en PEM CIFRADOS por el servidor con
--    AES-256-GCM (clave VERIFACTU_CERT_KEY, fuera de la base de datos). La contraseña del .p12 no se guarda nunca.
--    El titular NO puede leer las columnas cifradas (permiso por columna) ni escribir nada: guardar y borrar van por
--    funciones SECURITY DEFINER solo de service_role.
-- 2. verifactu_certificate_save (solo service_role): vuelve a comprobar en SQL que el NIF del certificado es el del perfil y que
--    está vigente; guarda el certificado y crea la cadena del NIF (o la toma si quedó sin titular) con verified_at = now().
--    Esto levanta la barrera issuer_unverified de 20261203000100. Si la cadena es de otro titular: issuer_taken.
-- 3. verifactu_certificate_delete (solo service_role): borra el certificado. La cadena sigue (verified_at se mantiene), pero
--    sin certificado vigente no se encadena (punto 5) ni se remite nada.
-- 4. Remisión: columnas nuevas del registro (CSV del envío, código de error, intentos, último intento) y control del envío en la
--    cadena (remission_next_at: no antes de esa hora, por TiempoEsperaEnvio; remission_lock_until: un solo envío a la vez).
--    verifactu_remission_claim toma, en orden de cadena, hasta 1000 registros pendientes (o enviados sin respuesta) de la
--    cadena del titular y los marca 'sent'; verifactu_remission_release libera la cadena y fija la espera. El resultado de cada
--    registro lo anota el servidor con UPDATE de las columnas remission_* (único permiso de service_role sobre la tabla).
--    Un registro aceptado, aceptado con errores o rechazado ya no cambia de estado (verifactu_remission_final).
--    'accepted_unconfirmed' («aceptado sin confirmar»: la AEAT contestó 3000 duplicado con el registro ya aceptado, pero sin
--    CSV nuestro): no se vuelve a tomar para enviar y NO es definitivo, para poder confirmarlo después.
-- 5. Encadenar (insertar en verifactu_records, también por verifactu_append_record) exige que el titular tenga AHORA un
--    certificado vigente del mismo NIF; si no, issuer_unverified. El verified_at de la cadena es histórico y ya no basta.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Certificados
-- ---------------------------------------------------------------------
create table public.verifactu_certificates (
  owner_id uuid primary key references public.profiles (id) on delete cascade,
  nif text not null check (nif ~ '^[0-9A-Z]{9}$'),
  kind text not null check (kind in ('persona_fisica', 'representante')),
  holder_name text not null check (char_length(holder_name) between 1 and 200),
  issuer_name text not null check (char_length(issuer_name) between 1 and 200),
  fingerprint_sha256 text not null check (fingerprint_sha256 ~ '^[0-9A-F]{64}$'),
  not_before timestamptz not null,
  not_after timestamptz not null,
  -- «v1.» + base64(iv | etiqueta | cifrado). Nunca en claro.
  key_enc text not null check (key_enc ~ '^v1\.[A-Za-z0-9+/=]+$' and char_length(key_enc) <= 20000),
  cert_enc text not null check (cert_enc ~ '^v1\.[A-Za-z0-9+/=]+$' and char_length(cert_enc) <= 60000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint verifactu_certificates_validity check (not_after > not_before)
);
create index verifactu_certificates_nif_idx on public.verifactu_certificates (nif);

alter table public.verifactu_certificates enable row level security;
create policy verifactu_certificates_select on public.verifactu_certificates for select to authenticated using (owner_id = auth.uid());
create policy mfa_required on public.verifactu_certificates as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));

revoke all on public.verifactu_certificates from public, anon, authenticated, service_role;
-- El titular solo ve metadatos; las columnas cifradas no tienen permiso para él.
grant select (owner_id, nif, kind, holder_name, issuer_name, fingerprint_sha256, not_before, not_after, created_at, updated_at)
  on public.verifactu_certificates to authenticated;
grant select on public.verifactu_certificates to service_role;

-- ---------------------------------------------------------------------
-- 4a. Columnas de remisión
-- ---------------------------------------------------------------------
alter table public.verifactu_records
  -- CSV del envío en el que la AEAT aceptó el registro (Alfanumérico(16) según la especificación; margen hasta 40).
  add column remission_csv text check (remission_csv ~ '^[0-9A-Za-z]{1,40}$'),
  -- Código de error de la AEAT (CodigoErrorRegistro o el de un SOAP Fault) o uno propio corto (http_503, network…).
  add column remission_error_code text check (remission_error_code ~ '^[0-9A-Za-z_.-]{1,40}$'),
  add column remission_attempts integer not null default 0 check (remission_attempts >= 0),
  add column remission_last_attempt_at timestamptz;

-- «Aceptado sin confirmar» (3000 duplicado sin CSV). Sustituye la comprobación de 20261203000100 (nombre por defecto).
alter table public.verifactu_records
  drop constraint verifactu_records_remission_status_check,
  add constraint verifactu_records_remission_status_check
    check (remission_status in ('pending', 'sent', 'accepted', 'accepted_with_errors', 'accepted_unconfirmed', 'rejected'));

alter table public.verifactu_chains
  add column remission_next_at timestamptz,
  add column remission_lock_until timestamptz;

-- Inmutabilidad (sustituye a la de 20261203000100): además de las de antes, cambian solo las columnas de remisión nuevas. Un
-- registro con resultado definitivo (accepted, accepted_with_errors, rejected) ya no cambia su remisión: nunca se reenvía.
create or replace function app_private.verifactu_records_immutable() returns trigger
language plpgsql as $$
declare
  v_rem constant text[] := array['remission_status', 'remission_error', 'remission_updated_at', 'remission_csv',
    'remission_error_code', 'remission_attempts', 'remission_last_attempt_at'];
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'verifactu_record_immutable' using errcode = '42501';
  end if;
  if (to_jsonb(new) - (v_rem || array['owner_id', 'invoice_id'])) is distinct from (to_jsonb(old) - (v_rem || array['owner_id', 'invoice_id']))
     or (new.owner_id is distinct from old.owner_id and new.owner_id is not null)
     or (new.invoice_id is distinct from old.invoice_id and new.invoice_id is not null) then
    raise exception 'verifactu_record_immutable' using errcode = '42501';
  end if;
  if old.remission_status in ('accepted', 'accepted_with_errors', 'rejected')
     and (select jsonb_object_agg(k, to_jsonb(new) -> k) from unnest(v_rem) k) is distinct from (select jsonb_object_agg(k, to_jsonb(old) -> k) from unnest(v_rem) k) then
    raise exception 'verifactu_remission_final' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function app_private.verifactu_records_immutable() from public, anon, authenticated;

grant update (remission_csv, remission_error_code, remission_attempts, remission_last_attempt_at) on public.verifactu_records to service_role;

create index verifactu_records_unsent_idx on public.verifactu_records (issuer_nif, chain_seq) where remission_status in ('pending', 'sent');

-- ---------------------------------------------------------------------
-- 2. Guardar un certificado comprobado (y verificar la cadena del NIF)
-- ---------------------------------------------------------------------
create or replace function public.verifactu_certificate_save(
  p_owner uuid,
  p_nif text,
  p_kind text,
  p_holder_name text,
  p_issuer_name text,
  p_fingerprint text,
  p_not_before timestamptz,
  p_not_after timestamptz,
  p_key_enc text,
  p_cert_enc text
) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_tax_id text;
  v_chain public.verifactu_chains%rowtype;
begin
  perform app_private.require_service_role();
  -- Comprobación independiente de la del servidor: el NIF del certificado es exactamente el del perfil del titular.
  select p.tax_id into v_tax_id from public.profiles p where p.id = p_owner for update;
  if not found then
    raise exception 'profile_not_found' using errcode = '42501';
  end if;
  if v_tax_id is null or v_tax_id is distinct from p_nif then
    raise exception 'nif_mismatch' using errcode = '42501';
  end if;
  if p_not_before > now() or p_not_after <= now() then
    raise exception 'certificate_not_valid_now' using errcode = '22023';
  end if;

  select * into v_chain from public.verifactu_chains c where c.issuer_nif = p_nif for update;
  if found and v_chain.owner_id is not null and v_chain.owner_id <> p_owner then
    raise exception 'issuer_taken' using errcode = '42501';
  end if;

  insert into public.verifactu_certificates as c (owner_id, nif, kind, holder_name, issuer_name, fingerprint_sha256, not_before, not_after, key_enc, cert_enc)
  values (p_owner, p_nif, p_kind, p_holder_name, p_issuer_name, p_fingerprint, p_not_before, p_not_after, p_key_enc, p_cert_enc)
  on conflict (owner_id) do update
     set nif = excluded.nif, kind = excluded.kind, holder_name = excluded.holder_name, issuer_name = excluded.issuer_name,
         fingerprint_sha256 = excluded.fingerprint_sha256, not_before = excluded.not_before, not_after = excluded.not_after,
         key_enc = excluded.key_enc, cert_enc = excluded.cert_enc, updated_at = now();

  if v_chain.issuer_nif is null then
    insert into public.verifactu_chains (issuer_nif, owner_id, verified_at) values (p_nif, p_owner, now());
  else
    -- Cadena propia (se renueva la prueba) o sin titular tras un borrado de cuenta (este titular la continúa).
    update public.verifactu_chains set owner_id = p_owner, verified_at = now(), updated_at = now() where issuer_nif = p_nif;
  end if;
end $$;
revoke all on function public.verifactu_certificate_save(uuid, text, text, text, text, text, timestamptz, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.verifactu_certificate_save(uuid, text, text, text, text, text, timestamptz, timestamptz, text, text) to service_role;

-- ---------------------------------------------------------------------
-- 3. Borrar el certificado (la cadena sigue; deja de remitirse)
-- ---------------------------------------------------------------------
create or replace function public.verifactu_certificate_delete(p_owner uuid) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  delete from public.verifactu_certificates where owner_id = p_owner;
  return found;
end $$;
revoke all on function public.verifactu_certificate_delete(uuid) from public, anon, authenticated;
grant execute on function public.verifactu_certificate_delete(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 4b. Tomar el siguiente lote de la cadena (orden de cadena, máximo 1000) y liberarla
-- ---------------------------------------------------------------------
-- Rechazos (el servidor los traduce): remission_no_certificate (sin certificado vigente del NIF de la cadena),
-- remission_unverified (cadena sin titular o sin verificar), remission_busy (otro envío en curso), remission_wait (aún no ha
-- pasado TiempoEsperaEnvio y hay menos de 1000 registros por enviar; art. 16.2 de la Orden HAC/1177/2024).
create or replace function public.verifactu_remission_claim(p_owner uuid, p_issuer_nif text, p_limit integer, p_lease_seconds integer)
returns table (record_id uuid, kind text, chain_seq bigint, num_serie text, fecha_expedicion date, xml text, prior_status text, attempts integer)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_chain public.verifactu_chains%rowtype;
  v_unsent integer;
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
begin
  perform app_private.require_service_role();
  select * into v_chain from public.verifactu_chains c where c.issuer_nif = p_issuer_nif for update;
  if not found or v_chain.owner_id is distinct from p_owner or v_chain.verified_at is null then
    raise exception 'remission_unverified' using errcode = '42501';
  end if;
  if not exists (select 1 from public.verifactu_certificates k where k.owner_id = p_owner and k.nif = p_issuer_nif and k.not_after > now()) then
    raise exception 'remission_no_certificate' using errcode = '42501';
  end if;
  if v_chain.remission_lock_until is not null and v_chain.remission_lock_until > now() then
    raise exception 'remission_busy' using errcode = '55P03';
  end if;
  select count(*) into v_unsent from public.verifactu_records r where r.issuer_nif = p_issuer_nif and r.remission_status in ('pending', 'sent');
  if v_unsent = 0 then
    return;
  end if;
  if v_chain.remission_next_at is not null and v_chain.remission_next_at > now() and v_unsent < 1000 then
    raise exception 'remission_wait' using errcode = '55P03', detail = to_char(v_chain.remission_next_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  end if;

  update public.verifactu_chains
     set remission_lock_until = now() + make_interval(secs => least(greatest(coalesce(p_lease_seconds, 600), 60), 3600))
   where issuer_nif = p_issuer_nif;

  return query
  with picked as (
    select r.id, r.remission_status as prior
      from public.verifactu_records r
     where r.issuer_nif = p_issuer_nif and r.remission_status in ('pending', 'sent')
     order by r.chain_seq
     limit v_limit
  ), upd as (
    update public.verifactu_records r
       set remission_status = 'sent', remission_attempts = r.remission_attempts + 1, remission_last_attempt_at = now(),
           remission_updated_at = now()
      from picked
     where r.id = picked.id
    returning r.id, r.kind, r.chain_seq, r.num_serie, r.fecha_expedicion, r.xml, picked.prior, r.remission_attempts
  )
  select upd.id, upd.kind, upd.chain_seq, upd.num_serie, upd.fecha_expedicion, upd.xml, upd.prior, upd.remission_attempts
    from upd order by upd.chain_seq;
end $$;
revoke all on function public.verifactu_remission_claim(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.verifactu_remission_claim(uuid, text, integer, integer) to service_role;

create or replace function public.verifactu_remission_release(p_owner uuid, p_issuer_nif text, p_wait_seconds integer) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform app_private.require_service_role();
  update public.verifactu_chains
     set remission_lock_until = null,
         remission_next_at = now() + make_interval(secs => least(greatest(coalesce(p_wait_seconds, 60), 0), 86400)),
         updated_at = now()
   where issuer_nif = p_issuer_nif and owner_id = p_owner;
end $$;
revoke all on function public.verifactu_remission_release(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.verifactu_remission_release(uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------
-- 5. Encadenar exige un certificado vigente AHORA (no solo el verified_at histórico de la cadena)
-- ---------------------------------------------------------------------
-- Si el certificado se borró o caducó, verifactu_append_record (o cualquier INSERT) falla con issuer_unverified: el titular
-- debe subir uno vigente de su NIF. Va en un disparador para no reescribir verifactu_append_record de 20261203000100.
create or replace function app_private.verifactu_records_require_certificate() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.owner_id is null or not exists (
    select 1 from public.verifactu_certificates c
     where c.owner_id = new.owner_id and c.nif = new.issuer_nif and c.not_before <= now() and c.not_after > now()
  ) then
    raise exception 'issuer_unverified' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function app_private.verifactu_records_require_certificate() from public, anon, authenticated;

create trigger verifactu_records_require_certificate before insert on public.verifactu_records
  for each row execute function app_private.verifactu_records_require_certificate();
