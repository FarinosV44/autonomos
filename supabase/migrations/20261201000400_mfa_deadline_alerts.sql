-- Las alertas de plazos (20261201000100) se crearon en paralelo a la aplicación del segundo factor (20261201000300):
-- mismo requisito restrictivo que el resto de tablas de cliente.
create policy mfa_required on public.deadline_alerts as restrictive for all to authenticated
  using ((select app_private.mfa_ok())) with check ((select app_private.mfa_ok()));
