-- =====================================================================
-- Correos de acceso propios (docs/EMAIL.md, «Correos de acceso»): con RESEND_API_KEY, la confirmación del alta y el enlace
-- para crear una contraseña nueva los envía la app por Resend (auth.admin.generateLink + /auth/confirm/), y quedan en
-- email_log como 'auth_signup' y 'auth_recovery' (mismo tope de 24 h por titular y tipo que el resto, vía email_log_claim).
-- Solo amplía los tipos admitidos; no cambia permisos ni la función.
-- =====================================================================

alter table public.email_log drop constraint if exists email_log_kind_check;
alter table public.email_log add constraint email_log_kind_check check (kind in (
  'welcome', 'login_alert', 'password_changed', 'mfa_enabled', 'mfa_disabled',
  'verifactu_certificate_saved', 'verifactu_certificate_removed',
  'auth_signup', 'auth_recovery'
));
