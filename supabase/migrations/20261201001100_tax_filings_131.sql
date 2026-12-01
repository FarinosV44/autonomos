-- =====================================================================
-- «Modo trimestre»: el cliente en módulos presenta el modelo 131, que la restricción original de tax_filings no admitía.
-- NO aplicada en ningún proyecto. Solo amplía la lista de modelos; no cambia RLS, GRANT ni la política restrictiva
-- mfa_required (20261201000300). Los estados posteriores a «borrador» siguen fijándose solo desde el servidor (service_role).
-- =====================================================================
alter table public.tax_filings drop constraint if exists tax_filings_model_check;
alter table public.tax_filings
  add constraint tax_filings_model_check check (model in ('130', '131', '303', '390', '111', '115', '180', '190', '347', '349', '100'));
