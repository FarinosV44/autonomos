-- =====================================================================
-- «Tu año fiscal»: datos del perfil que faltaban para decidir qué modelos te tocan (onboarding en /app/bienvenida/
-- y Ajustes). NO aplicada en ningún proyecto: se revisa y se aplica junto con las demás.
--
-- Seguridad: no hay tabla nueva. Las columnas viven en public.profiles, que ya tiene RLS de titular
-- (profiles_select / profiles_update_own, core) y la política RESTRICTIVA mfa_required (20261201000300): sin JWT aal2,
-- quien tiene un factor verificado no lee ni escribe nada propio, tampoco estas columnas. El GRANT es por columna
-- (el cliente solo puede actualizar lo que se lista aquí).
-- =====================================================================
alter table public.profiles
  -- Factura a empresas u otros profesionales (no a particulares): condiciona la retención de IRPF en sus facturas.
  add column bills_companies boolean not null default false,
  -- Método de estimación del IRPF. `irpf_regime` (directa | modulos | exento_130) sigue siendo lo que lee el calendario:
  -- el servidor lo deriva de este campo y de «más del 70 % con retención».
  add column estimation_mode text not null default 'directa_simplificada'
    check (estimation_mode in ('directa_simplificada', 'directa_normal', 'modulos')),
  -- Rendimiento neto mensual previsto antes de la cuota (€/mes): alimenta la base de RETA sugerida.
  add column expected_net_monthly numeric(10, 2)
    check (expected_net_monthly is null or expected_net_monthly between 0 and 1000000);

grant update (bills_companies, estimation_mode, expected_net_monthly) on public.profiles to authenticated;

-- BACKFILL: los perfiles anteriores solo tenían `irpf_regime`. Se conserva sin tocarlo y se refleja en las columnas nuevas para que
-- el formulario de Ajustes muestre lo que ya había y guardarlo no cambie el régimen sin querer:
--  * módulos → estimation_mode = 'modulos' (la directa normal no se podía indicar antes: queda la simplificada por defecto);
--  * exento_130 (más del 70 % con retención) → bills_companies = true, porque esa exoneración solo existe si se factura a empresas.
update public.profiles set estimation_mode = 'modulos' where irpf_regime = 'modulos';
update public.profiles set bills_companies = true where irpf_regime = 'exento_130';
-- FIN BACKFILL
