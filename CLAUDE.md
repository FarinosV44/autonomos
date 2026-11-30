# Asesoría Fiscal Digital — instrucciones permanentes del proyecto

- **Dominio:** asesoriafiscaldigital.es. **Repositorio:** FarinosV44/autonomos. El encargo completo está en `docs/MASTER-PROMPT.md` (la adenda inicial prevalece).
- **Al retomar:** lee primero `docs/PROGRESS.md` y actualízalo al cerrar cada unidad de trabajo.
- **Delimitación (vinculante):** `docs/BUSINESS-SCOPE.md`.
  - Somos autónomos, profesionales y microempresas en España.
  - No creamos contenido ni páginas sobre Amazon/marketplaces, ventas internacionales, OSS/IOSS, representación fiscal, registro de IVA en otros países, EPR ni GPSR. Eso es de European Commerce Compliance (asesoriafiscalecommerce.es).
  - Venta cruzada solo con necesidad real, con `SisterReferral`.
  - Marcas, datos y captación separados.
- **SEO:** la estrategia está en `docs/SEO-STRATEGY.md`. Toda keyword nueva se contrasta con la delimitación antes de crear la página. Los agentes SEO deben respetarla.
- **Cálculos:** solo los hace el motor `packages/tax-engine` (determinista, versionado, con fuentes). Si cambia una regla, sube `ENGINE_VERSION` o `CALENDAR_VERSION`.
- **Entorno local:** el puerto 3100 es de otra app del usuario y no se toca. Esta app usa el 3217.
- **Comprobaciones antes de commit:** `npx tsc --noEmit`, `npx vitest run`, `npx next build` y `npx playwright test`.
- **Prohibido sin orden expresa:** desplegar a producción, contratar servicios de pago o publicar.
