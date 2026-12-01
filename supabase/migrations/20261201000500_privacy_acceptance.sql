-- =====================================================================
-- Aceptación de la política de privacidad y de las condiciones
--
-- 1. accept_privacy_policy(p_version): el propio usuario registra su aceptación (la hora la pone el servidor).
--    Mismo patrón que set_marketing_consent. Solo si aún no consta y solo para la versión vigente (la de
--    src/content/site.ts PRIVACY_POLICY_VERSION; una prueba comprueba que coinciden). El cliente no puede fijar
--    ni borrar estos campos por otra vía (la concesión de UPDATE por columnas no los incluye).
-- 2. Al confirmarse el correo de una cuenta cuyo metadato ya no lleva privacy_accepted = 'true' (p. ej. un
--    acceso con Google que se vincula a una cuenta creada por otra persona y sin confirmar), se borra la
--    aceptación del perfil: quien la dio no es quien ahora controla la cuenta.
-- =====================================================================

create or replace function public.accept_privacy_policy(p_version text) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_current constant text := '2026-11-30';
  v_rows int;
begin
  if auth.uid() is null or p_version is distinct from v_current then
    return false;
  end if;
  -- Con segundo factor activado, solo con sesión aal2 (igual que las políticas RLS de las tablas de cliente).
  if not app_private.mfa_ok() then
    return false;
  end if;
  update public.profiles
     set privacy_accepted_at = now(), privacy_policy_version = v_current
   where id = auth.uid() and privacy_accepted_at is null;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end $$;
revoke all on function public.accept_privacy_policy(text) from public, anon;
grant execute on function public.accept_privacy_policy(text) to authenticated;

create or replace function app_private.clear_privacy_on_identity_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old boolean := coalesce(old.raw_user_meta_data ->> 'privacy_accepted', '') = 'true';
  v_new boolean := coalesce(new.raw_user_meta_data ->> 'privacy_accepted', '') = 'true';
begin
  -- (a) el correo se confirma ahora y el metadato ya no lleva la aceptación; (b) el metadato la pierde.
  if (old.email_confirmed_at is null and new.email_confirmed_at is not null and not v_new) or (v_old and not v_new) then
    update public.profiles set privacy_accepted_at = null, privacy_policy_version = null where id = new.id;
  end if;
  return new;
end $$;
revoke all on function app_private.clear_privacy_on_identity_change() from public, anon, authenticated;

drop trigger if exists on_auth_user_identity_change on auth.users;
create trigger on_auth_user_identity_change after update of email_confirmed_at, raw_user_meta_data on auth.users
  for each row execute function app_private.clear_privacy_on_identity_change();
