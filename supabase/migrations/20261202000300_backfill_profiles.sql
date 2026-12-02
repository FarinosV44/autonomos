-- Perfiles que faltan: usuarios de Auth creados ANTES de aplicar la migración base (el disparador on_auth_user_created no existía)
-- se quedaron sin fila en public.profiles. Sin ella falla todo lo que la referencia (subscriptions, invoices, …): por ejemplo,
-- vincular el cliente de Stripe al contratar («No se ha podido vincular el cliente», violación de clave foránea 23503).
-- Idempotente. No se presume aceptación de la política de privacidad: privacy_accepted_at queda vacío y la app la pedirá.
insert into public.profiles (id)
select u.id
  from auth.users u
 where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;
